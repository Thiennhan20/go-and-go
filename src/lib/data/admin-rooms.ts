import crypto from "node:crypto";
import { AppError } from "@/lib/data/repository";
import { AVATAR_URL_TTL, COVER_URL_TTL, POST_PHOTO_URL_TTL } from "@/lib/data/supabase/mappers";
import {
  buildKeysetCursorFilter,
  clampPageLimit,
  decodeTimeIdCursor,
  encodeTimeIdCursor,
  sanitizeSearchToken,
} from "@/lib/domain/pagination";
import { isRoomExpired } from "@/lib/domain/room-expiry";
import type { PaginatedResult, RoomVisibility } from "@/lib/domain/types";
import { invalidatePublicCaches } from "@/lib/redis/app-cache";
import { type AdminSession, recordAdminAuditLog } from "@/lib/security/admin-auth";
import {
  hashRoomPassword,
  ROOM_PASSWORD_MAX_LENGTH,
  ROOM_PASSWORD_MIN_LENGTH,
} from "@/lib/security/room-password";
import { runInBackground } from "@/lib/server/background";
import {
  createPresignedR2Url,
  deleteObjectFromR2,
  deleteObjectsFromR2InBatches,
} from "@/lib/storage/r2";
import type { createSupabaseAdminClient } from "@/lib/supabase/admin";

type AdminClient = ReturnType<typeof createSupabaseAdminClient>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type AdminRoomsSort = "newest" | "expiring_soon" | "members" | "photos";

export interface AdminRoomListItem {
  id: string;
  name: string;
  visibility: RoomVisibility;
  hasPassword: boolean;
  meetingLabel: string | null;
  coverImageUrl: string | null;
  createdBy: string;
  creatorName: string;
  creatorEmail: string;
  memberCount: number;
  photoCount: number;
  likeCount: number;
  commentCount: number;
  expiresAt: string;
  isExpired: boolean;
  deletedAt: string | null;
  deletedBy: string | null;
  deletedByName: string | null;
  isDeleted: boolean;
  createdAt: string;
}

export interface AdminRoomMemberDto {
  id: string;
  userId: string;
  role: "owner" | "member";
  displayName: string;
  email: string;
  avatarUrl: string | null;
  joinedAt: string;
}

export interface AdminRoomInviteDto {
  id: string;
  token: string;
  createdBy: string | null;
  expiresAt: string;
  revokedAt: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface AdminRoomPhotoDto {
  id: string;
  uploadedBy: string;
  uploadedByName: string;
  caption: string | null;
  locationLabel: string | null;
  sizeBytes: number;
  likeCount: number;
  signedUrl: string;
  thumbnailUrl: string;
  deletedAt: string | null;
  deletedBy: string | null;
  isDeleted: boolean;
  createdAt: string;
}

export interface AdminRoomCommentDto {
  id: string;
  userId: string;
  authorName: string;
  authorEmail: string;
  content: string;
  deletedAt: string | null;
  deletedBy: string | null;
  isDeleted: boolean;
  createdAt: string;
}

export interface AdminRoomDetailDto {
  room: {
    id: string;
    name: string;
    visibility: RoomVisibility;
    hasPassword: boolean;
    meetingLabel: string | null;
    meetingLat: number | null;
    meetingLng: number | null;
    coverImageUrl: string | null;
    createdBy: string;
    creatorName: string;
    creatorEmail: string;
    expiresAt: string;
    isExpired: boolean;
    deletedAt: string | null;
    deletedBy: string | null;
    deletedByName: string | null;
    isDeleted: boolean;
    createdAt: string;
    updatedAt: string;
  };
  stats: {
    memberCount: number;
    photoCount: number;
    likeCount: number;
    commentCount: number;
  };
  members: AdminRoomMemberDto[];
  invites: AdminRoomInviteDto[];
  photos: AdminRoomPhotoDto[];
  comments: AdminRoomCommentDto[];
}

export interface ListAdminRoomsOptions {
  q?: string | null;
  visibility?: "all" | "public" | "private";
  status?: "all" | "active" | "expired" | "deleted";
  sort?: AdminRoomsSort;
  cursor?: string | null;
  limit?: number;
}

function assertSuperAdminForHardDelete(actor: AdminSession) {
  if (actor.role !== "super_admin") {
    throw new AppError(
      "FORBIDDEN_SUPER_ADMIN_ONLY",
      "Chỉ Super Admin mới được phép xóa vĩnh viễn phòng và dọn thùng rác.",
      403,
    );
  }
}

export async function listAdminRooms(
  adminClient: AdminClient,
  options: ListAdminRoomsOptions = {},
): Promise<PaginatedResult<AdminRoomListItem>> {
  const sort: AdminRoomsSort = options.sort ?? "newest";
  const limit = clampPageLimit(options.limit, 20, 40);
  const nowIso = new Date().toISOString();

  let query = adminClient
    .from("groups")
    .select(
      "id, name, visibility, has_password, meeting_label, cover_storage_path, created_by, expires_at, deleted_at, deleted_by, created_at",
    );

  if (options.visibility === "public" || options.visibility === "private") {
    query = query.eq("visibility", options.visibility);
  }
  if (options.status === "deleted") {
    query = query.not("deleted_at", "is", null);
  } else {
    query = query.is("deleted_at", null);
    if (options.status === "active") {
      query = query.gt("expires_at", nowIso);
    } else if (options.status === "expired") {
      query = query.lte("expires_at", nowIso);
    }
  }

  const rawQ = options.q?.trim() ?? "";
  if (rawQ) {
    if (UUID_RE.test(rawQ)) {
      query = query.eq("id", rawQ);
    } else {
      const token = sanitizeSearchToken(rawQ);
      if (token) {
        const { data: matchedProfiles } = await adminClient
          .from("profiles")
          .select("id")
          .or(`display_name.ilike.%${token}%,email.ilike.%${token}%`)
          .limit(30);
        const creatorIds = ((matchedProfiles ?? []) as Array<{ id: string }>).map((p) => p.id);
        if (creatorIds.length > 0) {
          query = query.or(
            `name.ilike.%${token}%,meeting_label.ilike.%${token}%,created_by.in.(${creatorIds.join(",")})`,
          );
        } else {
          query = query.or(`name.ilike.%${token}%,meeting_label.ilike.%${token}%`);
        }
      }
    }
  }

  // Sắp xếp theo members/photos cần lấy tối đa 100 bản ghi gần nhất để sort trong RAM
  const useMemorySort = sort === "members" || sort === "photos";
  let pageRows: Array<{
    id: string;
    name: string;
    visibility: RoomVisibility;
    has_password: boolean | null;
    meeting_label: string | null;
    cover_storage_path?: string | null;
    created_by: string;
    expires_at: string | null;
    deleted_at: string | null;
    deleted_by: string | null;
    created_at: string;
  }> = [];
  let nextCursor: string | null = null;
  let hasMore = false;

  if (useMemorySort) {
    const { data, error } = await query
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(100);
    if (error) {
      throw new AppError("ADMIN_ROOMS_QUERY_FAILED", "Không thể tải danh sách phòng.", 500);
    }
    pageRows = (data ?? []) as typeof pageRows;
  } else if (sort === "expiring_soon") {
    const { data, error } = await query
      .order("expires_at", { ascending: true })
      .order("id", { ascending: false })
      .limit(60);
    if (error) {
      throw new AppError("ADMIN_ROOMS_QUERY_FAILED", "Không thể tải danh sách phòng.", 500);
    }
    pageRows = (data ?? []) as typeof pageRows;
  } else {
    const cursor = decodeTimeIdCursor(options.cursor);
    if (cursor) {
      query = query.or(buildKeysetCursorFilter(cursor));
    }
    const { data, error } = await query
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(limit + 1);
    if (error) {
      throw new AppError("ADMIN_ROOMS_QUERY_FAILED", "Không thể tải danh sách phòng.", 500);
    }
    const rawRows = (data ?? []) as typeof pageRows;
    hasMore = rawRows.length > limit;
    pageRows = hasMore ? rawRows.slice(0, limit) : rawRows;
    const lastRow = pageRows[pageRows.length - 1];
    nextCursor =
      hasMore && lastRow ? encodeTimeIdCursor(lastRow.created_at, lastRow.id) : null;
  }

  if (pageRows.length === 0) {
    return { items: [], nextCursor: null, hasMore: false };
  }

  const groupIds = pageRows.map((g) => g.id);
  const profileIds = Array.from(
    new Set(
      [
        ...pageRows.map((g) => g.created_by),
        ...pageRows.map((g) => g.deleted_by ?? ""),
      ].filter(Boolean),
    ),
  );

  const [{ data: creatorRows }, { data: statsRows }, coverUrls] = await Promise.all([
    profileIds.length > 0
      ? adminClient
          .from("profiles")
          .select("id, display_name, email")
          .in("id", profileIds)
      : Promise.resolve({ data: [] }),
    adminClient.rpc("rpc_lobby_room_stats", { p_group_ids: groupIds }),
    Promise.all(
      pageRows.map((g) =>
        g.cover_storage_path
          ? createPresignedR2Url(g.cover_storage_path, COVER_URL_TTL).catch(() => "")
          : Promise.resolve(""),
      ),
    ),
  ]);

  const creatorMap = new Map(
    (
      (creatorRows ?? []) as Array<{ id: string; display_name: string | null; email: string | null }>
    ).map((c) => [c.id, c]),
  );
  const statsMap = new Map(
    (
      (statsRows ?? []) as Array<{
        group_id: string;
        member_count: number | string;
        photo_count: number | string;
        like_count: number | string;
        comment_count: number | string;
      }>
    ).map((s) => [
      s.group_id,
      {
        memberCount: Number(s.member_count ?? 0),
        photoCount: Number(s.photo_count ?? 0),
        likeCount: Number(s.like_count ?? 0),
        commentCount: Number(s.comment_count ?? 0),
      },
    ]),
  );

  let items: AdminRoomListItem[] = pageRows.map((g, idx) => {
    const creator = creatorMap.get(g.created_by);
    const deleter = g.deleted_by ? creatorMap.get(g.deleted_by) : null;
    const stat = statsMap.get(g.id);
    const expiresAt =
      g.expires_at ??
      new Date(new Date(g.created_at).getTime() + 24 * 60 * 60 * 1000).toISOString();

    return {
      id: g.id,
      name: g.name,
      visibility: g.visibility ?? "public",
      hasPassword: Boolean(g.has_password),
      meetingLabel: g.meeting_label,
      coverImageUrl: coverUrls[idx] || null,
      createdBy: g.created_by,
      creatorName: creator?.display_name?.trim() || "Thành viên",
      creatorEmail: creator?.email?.trim() || "",
      memberCount: stat?.memberCount ?? 0,
      photoCount: stat?.photoCount ?? 0,
      likeCount: stat?.likeCount ?? 0,
      commentCount: stat?.commentCount ?? 0,
      expiresAt,
      isExpired: isRoomExpired(expiresAt),
      deletedAt: g.deleted_at ?? null,
      deletedBy: g.deleted_by ?? null,
      deletedByName: deleter?.display_name?.trim() || deleter?.email?.trim() || null,
      isDeleted: Boolean(g.deleted_at),
      createdAt: g.created_at,
    };
  });

  if (sort === "members") {
    items = items
      .sort((a, b) => b.memberCount - a.memberCount || b.photoCount - a.photoCount)
      .slice(0, limit);
  } else if (sort === "photos") {
    items = items
      .sort((a, b) => b.photoCount - a.photoCount || b.likeCount - a.likeCount)
      .slice(0, limit);
  }

  return { items, nextCursor, hasMore };
}

export async function getAdminRoomDetail(
  adminClient: AdminClient,
  groupId: string,
): Promise<AdminRoomDetailDto> {
  if (!UUID_RE.test(groupId)) {
    throw new AppError("INVALID_GROUP_ID", "Mã phòng không hợp lệ.", 400);
  }

  const [
    groupRes,
    membersRes,
    invitesRes,
    photosRes,
    commentsRes,
    statsRes,
  ] = await Promise.all([
    adminClient
      .from("groups")
      .select(
        "id, name, visibility, has_password, meeting_label, meeting_lat, meeting_lng, cover_storage_path, created_by, expires_at, deleted_at, deleted_by, created_at, updated_at",
      )
      .eq("id", groupId)
      .maybeSingle(),
    adminClient
      .from("group_members")
      .select("id, user_id, role, joined_at")
      .eq("group_id", groupId)
      .order("joined_at", { ascending: true }),
    adminClient
      .from("group_invites")
      .select("id, token, created_by, expires_at, revoked_at, created_at")
      .eq("group_id", groupId)
      .order("created_at", { ascending: false })
      .limit(10),
    adminClient
      .from("lunch_photos")
      .select(
        "id, uploaded_by, caption, location_label, size_bytes, storage_path, thumbnail_storage_path, deleted_at, deleted_by, created_at, photo_likes(user_id)",
      )
      .eq("group_id", groupId)
      .order("created_at", { ascending: false })
      .limit(40),
    adminClient
      .from("room_comments")
      .select("id, user_id, content, deleted_at, deleted_by, created_at")
      .eq("group_id", groupId)
      .order("created_at", { ascending: false })
      .limit(50),
    adminClient.rpc("rpc_lobby_room_stats", { p_group_ids: [groupId] }),
  ]);

  if (groupRes.error) {
    throw new AppError("ADMIN_ROOM_LOAD_FAILED", "Không thể tải chi tiết phòng.", 500);
  }
  if (!groupRes.data) {
    throw new AppError("GROUP_NOT_FOUND", "Không tìm thấy phòng này.", 404);
  }

  const g = groupRes.data as {
    id: string;
    name: string;
    visibility: RoomVisibility;
    has_password: boolean | null;
    meeting_label: string | null;
    meeting_lat: number | null;
    meeting_lng: number | null;
    cover_storage_path: string | null;
    created_by: string;
    expires_at: string | null;
    deleted_at: string | null;
    deleted_by: string | null;
    created_at: string;
    updated_at: string;
  };

  const memberRows = (membersRes.data ?? []) as Array<{
    id: string;
    user_id: string;
    role: "owner" | "member";
    joined_at: string;
  }>;
  const inviteRows = (invitesRes.data ?? []) as Array<{
    id: string;
    token: string;
    created_by: string | null;
    expires_at: string;
    revoked_at: string | null;
    created_at: string;
  }>;
  const photoRows = (photosRes.data ?? []) as Array<{
    id: string;
    uploaded_by: string;
    caption: string | null;
    location_label: string | null;
    size_bytes: number;
    storage_path: string;
    thumbnail_storage_path: string | null;
    deleted_at: string | null;
    deleted_by: string | null;
    created_at: string;
    photo_likes?: Array<{ user_id: string }> | null;
  }>;
  const commentRows = (commentsRes.data ?? []) as Array<{
    id: string;
    user_id: string;
    content: string;
    deleted_at: string | null;
    deleted_by: string | null;
    created_at: string;
  }>;

  const userIds = Array.from(
    new Set(
      [
        g.created_by,
        g.deleted_by ?? "",
        ...memberRows.map((m) => m.user_id),
        ...photoRows.map((p) => p.uploaded_by),
        ...commentRows.map((c) => c.user_id),
      ].filter(Boolean),
    ),
  );

  const [profilesRes, coverUrl, signedPhotos] = await Promise.all([
    userIds.length > 0
      ? adminClient
          .from("profiles")
          .select("id, display_name, email, avatar_key")
          .in("id", userIds)
      : Promise.resolve({ data: [] }),
    g.cover_storage_path
      ? createPresignedR2Url(g.cover_storage_path, COVER_URL_TTL).catch(() => "")
      : Promise.resolve(""),
    Promise.all(
      photoRows.map(async (p) => {
        const [signedUrl, thumbUrl] = await Promise.all([
          createPresignedR2Url(p.storage_path, POST_PHOTO_URL_TTL).catch(() => ""),
          p.thumbnail_storage_path
            ? createPresignedR2Url(p.thumbnail_storage_path, POST_PHOTO_URL_TTL).catch(() => "")
            : Promise.resolve(""),
        ]);
        return { id: p.id, signedUrl, thumbnailUrl: thumbUrl || signedUrl };
      }),
    ),
  ]);

  const profileRows = (profilesRes.data ?? []) as Array<{
    id: string;
    display_name: string | null;
    email: string | null;
    avatar_key: string | null;
  }>;
  const avatarMap = new Map<string, string | null>();
  await Promise.all(
    profileRows.map(async (p) => {
      if (p.avatar_key) {
        const url = await createPresignedR2Url(p.avatar_key, AVATAR_URL_TTL).catch(() => "");
        avatarMap.set(p.id, url || null);
      } else {
        avatarMap.set(p.id, null);
      }
    }),
  );

  const profileMap = new Map(profileRows.map((p) => [p.id, p]));
  const signedPhotoMap = new Map(signedPhotos.map((p) => [p.id, p]));

  const statRow = Array.isArray(statsRes.data)
    ? (statsRes.data[0] as {
        member_count?: number | string;
        photo_count?: number | string;
        like_count?: number | string;
        comment_count?: number | string;
      } | undefined)
    : undefined;

  const expiresAt =
    g.expires_at ?? new Date(new Date(g.created_at).getTime() + 24 * 60 * 60 * 1000).toISOString();
  const creator = profileMap.get(g.created_by);
  const deleter = g.deleted_by ? profileMap.get(g.deleted_by) : null;
  const nowMs = Date.now();

  return {
    room: {
      id: g.id,
      name: g.name,
      visibility: g.visibility ?? "public",
      hasPassword: Boolean(g.has_password),
      meetingLabel: g.meeting_label,
      meetingLat: g.meeting_lat,
      meetingLng: g.meeting_lng,
      coverImageUrl: coverUrl || null,
      createdBy: g.created_by,
      creatorName: creator?.display_name?.trim() || "Thành viên",
      creatorEmail: creator?.email?.trim() || "",
      expiresAt,
      isExpired: isRoomExpired(expiresAt),
      deletedAt: g.deleted_at ?? null,
      deletedBy: g.deleted_by ?? null,
      deletedByName: deleter?.display_name?.trim() || deleter?.email?.trim() || null,
      isDeleted: Boolean(g.deleted_at),
      createdAt: g.created_at,
      updatedAt: g.updated_at,
    },
    stats: {
      memberCount: Number(statRow?.member_count ?? memberRows.length),
      photoCount: Number(statRow?.photo_count ?? photoRows.length),
      likeCount: Number(statRow?.like_count ?? 0),
      commentCount: Number(statRow?.comment_count ?? commentRows.length),
    },
    members: memberRows.map((m) => {
      const p = profileMap.get(m.user_id);
      return {
        id: m.id,
        userId: m.user_id,
        role: m.role,
        displayName: p?.display_name?.trim() || "Thành viên",
        email: p?.email?.trim() || "",
        avatarUrl: avatarMap.get(m.user_id) ?? null,
        joinedAt: m.joined_at,
      };
    }),
    invites: inviteRows.map((inv) => ({
      id: inv.id,
      token: inv.token,
      createdBy: inv.created_by,
      expiresAt: inv.expires_at,
      revokedAt: inv.revoked_at,
      isActive: !inv.revoked_at && new Date(inv.expires_at).getTime() > nowMs,
      createdAt: inv.created_at,
    })),
    photos: photoRows.map((p) => {
      const urls = signedPhotoMap.get(p.id);
      return {
        id: p.id,
        uploadedBy: p.uploaded_by,
        uploadedByName: profileMap.get(p.uploaded_by)?.display_name?.trim() || "Thành viên",
        caption: p.caption,
        locationLabel: p.location_label,
        sizeBytes: p.size_bytes,
        likeCount: Array.isArray(p.photo_likes) ? p.photo_likes.length : 0,
        signedUrl: urls?.signedUrl ?? "",
        thumbnailUrl: urls?.thumbnailUrl ?? "",
        deletedAt: p.deleted_at ?? null,
        deletedBy: p.deleted_by ?? null,
        isDeleted: Boolean(p.deleted_at),
        createdAt: p.created_at,
      };
    }),
    comments: commentRows.map((c) => {
      const p = profileMap.get(c.user_id);
      return {
        id: c.id,
        userId: c.user_id,
        authorName: p?.display_name?.trim() || "Thành viên",
        authorEmail: p?.email?.trim() || "",
        content: c.content,
        deletedAt: c.deleted_at ?? null,
        deletedBy: c.deleted_by ?? null,
        isDeleted: Boolean(c.deleted_at),
        createdAt: c.created_at,
      };
    }),
  };
}

export interface UpdateAdminRoomPatch {
  name?: string;
  visibility?: RoomVisibility;
  meetingLabel?: string | null;
  meetingLat?: number | null;
  meetingLng?: number | null;
  expiresAt?: string;
  extendHours?: number;
  closeNow?: boolean;
  reopenHours?: number;
  roomPassword?: string;
  removePassword?: boolean;
  removeCover?: boolean;
}

export async function updateAdminRoom(
  adminClient: AdminClient,
  actor: AdminSession,
  groupId: string,
  patch: UpdateAdminRoomPatch,
  req?: Request,
): Promise<AdminRoomDetailDto> {
  if (!UUID_RE.test(groupId)) {
    throw new AppError("INVALID_GROUP_ID", "Mã phòng không hợp lệ.", 400);
  }

  const { data: existing, error: fetchErr } = await adminClient
    .from("groups")
    .select("id, name, visibility, expires_at, cover_storage_path")
    .eq("id", groupId)
    .maybeSingle();

  if (fetchErr || !existing) {
    throw new AppError("GROUP_NOT_FOUND", "Không tìm thấy phòng cần cập nhật.", 404);
  }

  const current = existing as {
    id: string;
    name: string;
    visibility: RoomVisibility;
    expires_at: string;
    cover_storage_path: string | null;
  };

  const nowIso = new Date().toISOString();
  const dbPatch: Record<string, unknown> = { updated_at: nowIso };
  let auditAction = "room.update";
  let oldCoverToDelete: string | null = null;

  if (patch.name !== undefined) dbPatch.name = patch.name.trim();
  if (patch.visibility !== undefined) dbPatch.visibility = patch.visibility;
  if (patch.meetingLabel !== undefined) dbPatch.meeting_label = patch.meetingLabel?.trim() || null;
  if (patch.meetingLat !== undefined) dbPatch.meeting_lat = patch.meetingLat;
  if (patch.meetingLng !== undefined) dbPatch.meeting_lng = patch.meetingLng;

  if (patch.closeNow) {
    dbPatch.expires_at = nowIso;
    auditAction = "room.lifecycle.close";
  } else if (typeof patch.reopenHours === "number" && patch.reopenHours > 0) {
    const nextIso = new Date(Date.now() + patch.reopenHours * 3600_000).toISOString();
    dbPatch.expires_at = nextIso;
    auditAction = "room.lifecycle.reopen";
  } else if (typeof patch.extendHours === "number" && patch.extendHours > 0) {
    const baseMs = Math.max(Date.now(), new Date(current.expires_at).getTime());
    const nextIso = new Date(baseMs + patch.extendHours * 3600_000).toISOString();
    dbPatch.expires_at = nextIso;
    auditAction = "room.lifecycle.extend";
  } else if (patch.expiresAt) {
    const parsed = new Date(patch.expiresAt);
    if (!Number.isFinite(parsed.getTime())) {
      throw new AppError("INVALID_EXPIRES_AT", "Thời gian hết hạn không hợp lệ.", 400);
    }
    const nextIso = parsed.toISOString();
    dbPatch.expires_at = nextIso;
    auditAction = "room.lifecycle.extend";
  }

  if (patch.removeCover && current.cover_storage_path) {
    dbPatch.cover_storage_path = null;
    oldCoverToDelete = current.cover_storage_path;
    auditAction = "room.cover.remove";
  }

  if (patch.roomPassword !== undefined) {
    const trimmed = patch.roomPassword.trim();
    if (trimmed.length < ROOM_PASSWORD_MIN_LENGTH || trimmed.length > ROOM_PASSWORD_MAX_LENGTH) {
      throw new AppError(
        "ROOM_PASSWORD_REQUIRED",
        `Mật khẩu phòng cần từ ${ROOM_PASSWORD_MIN_LENGTH} đến ${ROOM_PASSWORD_MAX_LENGTH} ký tự.`,
        400,
      );
    }
    const hash = await hashRoomPassword(trimmed);
    const { error: pwErr } = await adminClient.from("group_secrets").upsert({
      group_id: groupId,
      password_hash: hash,
      updated_at: nowIso,
    });
    if (pwErr) {
      throw new AppError("ROOM_PASSWORD_FAILED", "Không thể đặt lại mật khẩu phòng.", 500);
    }
    dbPatch.has_password = true;
    auditAction = "room.password.set";
  } else if (patch.removePassword) {
    await adminClient.from("group_secrets").delete().eq("group_id", groupId);
    dbPatch.has_password = false;
    auditAction = "room.password.remove";
  }

  const { error: updateErr } = await adminClient
    .from("groups")
    .update(dbPatch)
    .eq("id", groupId);
  if (updateErr) {
    throw new AppError("ADMIN_ROOM_UPDATE_FAILED", "Không thể cập nhật phòng.", 500);
  }

  if (oldCoverToDelete) {
    runInBackground(() => deleteObjectFromR2(oldCoverToDelete!).catch(() => {}));
  }

  await Promise.all([
    invalidatePublicCaches({ lobby: true, feed: true }),
    recordAdminAuditLog(adminClient, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: auditAction,
      targetType: "group",
      targetId: groupId,
      metadata: {
        name: dbPatch.name ?? current.name,
        visibility: dbPatch.visibility,
        expiresAt: dbPatch.expires_at,
        removeCover: Boolean(patch.removeCover),
        passwordUpdated: Boolean(patch.roomPassword),
        removePassword: Boolean(patch.removePassword),
      },
      req,
    }),
  ]);

  return getAdminRoomDetail(adminClient, groupId);
}

export async function removeAdminRoomMember(
  adminClient: AdminClient,
  actor: AdminSession,
  groupId: string,
  targetUserId: string,
  req?: Request,
): Promise<AdminRoomDetailDto> {
  if (!UUID_RE.test(groupId) || !UUID_RE.test(targetUserId)) {
    throw new AppError("INVALID_ID", "Mã phòng hoặc thành viên không hợp lệ.", 400);
  }

  const { data: membership } = await adminClient
    .from("group_members")
    .select("role")
    .eq("group_id", groupId)
    .eq("user_id", targetUserId)
    .maybeSingle();

  if (!membership) {
    throw new AppError("MEMBER_NOT_FOUND", "Không tìm thấy thành viên trong phòng.", 404);
  }
  if (membership.role === "owner") {
    throw new AppError(
      "CANNOT_REMOVE_OWNER",
      "Không thể đuổi chủ phòng. Hãy chuyển quyền chủ phòng cho người khác trước.",
      400,
    );
  }

  await adminClient
    .from("group_members")
    .delete()
    .eq("group_id", groupId)
    .eq("user_id", targetUserId);

  await Promise.all([
    invalidatePublicCaches({ lobby: true, feed: true }),
    recordAdminAuditLog(adminClient, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: "room.member.remove",
      targetType: "group",
      targetId: groupId,
      metadata: { targetUserId },
      req,
    }),
  ]);

  return getAdminRoomDetail(adminClient, groupId);
}

export async function transferAdminRoomOwner(
  adminClient: AdminClient,
  actor: AdminSession,
  groupId: string,
  newOwnerUserId: string,
  req?: Request,
): Promise<AdminRoomDetailDto> {
  if (!UUID_RE.test(groupId) || !UUID_RE.test(newOwnerUserId)) {
    throw new AppError("INVALID_ID", "Mã phòng hoặc thành viên không hợp lệ.", 400);
  }

  const { data: targetMember } = await adminClient
    .from("group_members")
    .select("id, role")
    .eq("group_id", groupId)
    .eq("user_id", newOwnerUserId)
    .maybeSingle();

  if (!targetMember) {
    throw new AppError("MEMBER_NOT_FOUND", "Người nhận quyền phải là thành viên của phòng.", 404);
  }

  await adminClient
    .from("group_members")
    .update({ role: "member" })
    .eq("group_id", groupId)
    .eq("role", "owner");

  await Promise.all([
    adminClient
      .from("group_members")
      .update({ role: "owner" })
      .eq("group_id", groupId)
      .eq("user_id", newOwnerUserId),
    adminClient
      .from("groups")
      .update({ created_by: newOwnerUserId, updated_at: new Date().toISOString() })
      .eq("id", groupId),
  ]);

  await Promise.all([
    invalidatePublicCaches({ lobby: true }),
    recordAdminAuditLog(adminClient, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: "room.owner.transfer",
      targetType: "group",
      targetId: groupId,
      metadata: { newOwnerUserId },
      req,
    }),
  ]);

  return getAdminRoomDetail(adminClient, groupId);
}

export async function createAdminRoomInvite(
  adminClient: AdminClient,
  actor: AdminSession,
  groupId: string,
  req?: Request,
): Promise<AdminRoomDetailDto> {
  if (!UUID_RE.test(groupId)) {
    throw new AppError("INVALID_GROUP_ID", "Mã phòng không hợp lệ.", 400);
  }

  const nowIso = new Date().toISOString();
  await adminClient
    .from("group_invites")
    .update({ revoked_at: nowIso })
    .eq("group_id", groupId)
    .is("revoked_at", null);

  await adminClient.from("group_invites").insert({
    group_id: groupId,
    token: crypto.randomBytes(16).toString("hex"),
    created_by: actor.userId,
    expires_at: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(),
  });

  await recordAdminAuditLog(adminClient, {
    actorUserId: actor.userId,
    actorEmail: actor.email,
    action: "room.invite.create",
    targetType: "group",
    targetId: groupId,
    req,
  });

  return getAdminRoomDetail(adminClient, groupId);
}

export async function revokeAdminRoomInvites(
  adminClient: AdminClient,
  actor: AdminSession,
  groupId: string,
  req?: Request,
): Promise<AdminRoomDetailDto> {
  if (!UUID_RE.test(groupId)) {
    throw new AppError("INVALID_GROUP_ID", "Mã phòng không hợp lệ.", 400);
  }

  await adminClient
    .from("group_invites")
    .update({ revoked_at: new Date().toISOString() })
    .eq("group_id", groupId)
    .is("revoked_at", null);

  await recordAdminAuditLog(adminClient, {
    actorUserId: actor.userId,
    actorEmail: actor.email,
    action: "room.invite.revoke",
    targetType: "group",
    targetId: groupId,
    req,
  });

  return getAdminRoomDetail(adminClient, groupId);
}

export async function softDeleteAdminRoom(
  adminClient: AdminClient,
  actor: AdminSession,
  groupId: string,
  req?: Request,
): Promise<{ deletedRoomId: string; deletedName: string }> {
  if (!UUID_RE.test(groupId)) {
    throw new AppError("INVALID_GROUP_ID", "Mã phòng không hợp lệ.", 400);
  }

  const { data: groupRow, error: findErr } = await adminClient
    .from("groups")
    .select("id, name, visibility, created_by, deleted_at")
    .eq("id", groupId)
    .maybeSingle();

  if (findErr) {
    throw new AppError("ADMIN_ROOM_DELETE_FAILED", "Không thể truy vấn phòng cần xóa.", 500);
  }
  if (!groupRow) {
    throw new AppError("GROUP_NOT_FOUND", "Không tìm thấy phòng cần xóa.", 404);
  }

  const typedGroup = groupRow as {
    id: string;
    name: string;
    visibility: string;
    created_by: string;
    deleted_at: string | null;
  };
  if (typedGroup.deleted_at) {
    return { deletedRoomId: groupId, deletedName: typedGroup.name };
  }

  const nowIso = new Date().toISOString();
  const { error: updateErr } = await adminClient
    .from("groups")
    .update({ deleted_at: nowIso, deleted_by: actor.userId, updated_at: nowIso })
    .eq("id", groupId)
    .is("deleted_at", null);

  if (updateErr) {
    throw new AppError("ADMIN_ROOM_DELETE_FAILED", "Không thể đưa phòng vào thùng rác.", 500);
  }

  await Promise.all([
    invalidatePublicCaches({ lobby: true, feed: true }),
    recordAdminAuditLog(adminClient, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: "room.soft_delete",
      targetType: "group",
      targetId: groupId,
      metadata: {
        name: typedGroup.name,
        visibility: typedGroup.visibility,
        createdBy: typedGroup.created_by,
      },
      req,
    }),
  ]);

  return { deletedRoomId: groupId, deletedName: typedGroup.name };
}

export async function restoreAdminRoom(
  adminClient: AdminClient,
  actor: AdminSession,
  groupId: string,
  req?: Request,
): Promise<AdminRoomDetailDto> {
  if (!UUID_RE.test(groupId)) {
    throw new AppError("INVALID_GROUP_ID", "Mã phòng không hợp lệ.", 400);
  }

  const { data: groupRow, error: findErr } = await adminClient
    .from("groups")
    .select("id, name, deleted_at")
    .eq("id", groupId)
    .maybeSingle();

  if (findErr || !groupRow) {
    throw new AppError("GROUP_NOT_FOUND", "Không tìm thấy phòng cần khôi phục.", 404);
  }

  const typedGroup = groupRow as { id: string; name: string; deleted_at: string | null };
  if (typedGroup.deleted_at) {
    const nowIso = new Date().toISOString();
    const { error: updateErr } = await adminClient
      .from("groups")
      .update({ deleted_at: null, deleted_by: null, updated_at: nowIso })
      .eq("id", groupId);

    if (updateErr) {
      throw new AppError("ADMIN_ROOM_RESTORE_FAILED", "Không thể khôi phục phòng.", 500);
    }

    await Promise.all([
      invalidatePublicCaches({ lobby: true, feed: true }),
      recordAdminAuditLog(adminClient, {
        actorUserId: actor.userId,
        actorEmail: actor.email,
        action: "room.restore",
        targetType: "group",
        targetId: groupId,
        metadata: { name: typedGroup.name },
        req,
      }),
    ]);
  }

  return getAdminRoomDetail(adminClient, groupId);
}

export async function hardDeleteAdminRoom(
  adminClient: AdminClient,
  actor: AdminSession,
  groupId: string,
  req?: Request,
): Promise<{ deletedRoomId: string; deletedName: string; mediaCount: number }> {
  assertSuperAdminForHardDelete(actor);
  if (!UUID_RE.test(groupId)) {
    throw new AppError("INVALID_GROUP_ID", "Mã phòng không hợp lệ.", 400);
  }

  const [{ data: groupRow }, { data: photoRows }] = await Promise.all([
    adminClient
      .from("groups")
      .select("id, name, visibility, created_by, cover_storage_path")
      .eq("id", groupId)
      .maybeSingle(),
    adminClient
      .from("lunch_photos")
      .select("storage_path, thumbnail_storage_path")
      .eq("group_id", groupId),
  ]);

  if (!groupRow) {
    throw new AppError("GROUP_NOT_FOUND", "Không tìm thấy phòng cần xóa.", 404);
  }

  const typedGroup = groupRow as {
    id: string;
    name: string;
    visibility: string;
    created_by: string;
    cover_storage_path?: string | null;
  };

  const { error: deleteErr } = await adminClient.from("groups").delete().eq("id", groupId);
  if (deleteErr) {
    throw new AppError("ADMIN_ROOM_DELETE_FAILED", "Không thể xóa vĩnh viễn phòng này.", 500);
  }

  const keySet = new Set<string>();
  if (typedGroup.cover_storage_path) keySet.add(typedGroup.cover_storage_path);
  for (const row of (photoRows ?? []) as Array<{
    storage_path?: string | null;
    thumbnail_storage_path?: string | null;
  }>) {
    if (row.storage_path) keySet.add(row.storage_path);
    if (row.thumbnail_storage_path) keySet.add(row.thumbnail_storage_path);
  }

  if (keySet.size > 0) {
    const keys = Array.from(keySet);
    runInBackground(() => deleteObjectsFromR2InBatches(keys, 10));
  }

  await Promise.all([
    invalidatePublicCaches({ lobby: true, feed: true }),
    recordAdminAuditLog(adminClient, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: "room.hard_delete",
      targetType: "group",
      targetId: groupId,
      metadata: {
        name: typedGroup.name,
        visibility: typedGroup.visibility,
        createdBy: typedGroup.created_by,
        r2KeysQueued: keySet.size,
      },
      req,
    }),
  ]);

  return {
    deletedRoomId: groupId,
    deletedName: typedGroup.name,
    mediaCount: keySet.size,
  };
}

export async function bulkSoftDeleteAdminRooms(
  adminClient: AdminClient,
  actor: AdminSession,
  groupIds: string[],
  req?: Request,
  options?: { skipAudit?: boolean },
): Promise<{ deletedCount: number }> {
  const uniqueIds = Array.from(new Set(groupIds.filter((id) => UUID_RE.test(id)))).slice(0, 50);
  if (uniqueIds.length === 0) {
    throw new AppError("INVALID_GROUP_IDS", "Vui lòng chọn ít nhất một phòng hợp lệ.", 400);
  }

  const nowIso = new Date().toISOString();
  const { data: updatedRows, error } = await adminClient
    .from("groups")
    .update({ deleted_at: nowIso, deleted_by: actor.userId, updated_at: nowIso })
    .in("id", uniqueIds)
    .is("deleted_at", null)
    .select("id");

  if (error) {
    throw new AppError("ADMIN_ROOM_BULK_DELETE_FAILED", "Không thể đưa hàng loạt phòng vào thùng rác.", 500);
  }

  const affectedIds = ((updatedRows ?? []) as Array<{ id: string }>).map((g) => g.id);
  if (affectedIds.length === 0) {
    return { deletedCount: 0 };
  }

  await Promise.all([
    invalidatePublicCaches({ lobby: true, feed: true }),
    options?.skipAudit
      ? Promise.resolve()
      : recordAdminAuditLog(adminClient, {
          actorUserId: actor.userId,
          actorEmail: actor.email,
          action: "room.bulk_soft_delete",
          targetType: "group",
          targetId: null,
          metadata: { deletedCount: affectedIds.length, groupIds: affectedIds },
          req,
        }),
  ]);

  return { deletedCount: affectedIds.length };
}

export async function bulkRestoreAdminRooms(
  adminClient: AdminClient,
  actor: AdminSession,
  groupIds: string[],
  req?: Request,
): Promise<{ restoredCount: number }> {
  const uniqueIds = Array.from(new Set(groupIds.filter((id) => UUID_RE.test(id)))).slice(0, 50);
  if (uniqueIds.length === 0) {
    throw new AppError("INVALID_GROUP_IDS", "Vui lòng chọn ít nhất một phòng hợp lệ.", 400);
  }

  const nowIso = new Date().toISOString();
  const { data: updatedRows, error } = await adminClient
    .from("groups")
    .update({ deleted_at: null, deleted_by: null, updated_at: nowIso })
    .in("id", uniqueIds)
    .not("deleted_at", "is", null)
    .select("id");

  if (error) {
    throw new AppError("ADMIN_ROOM_BULK_RESTORE_FAILED", "Không thể khôi phục hàng loạt phòng.", 500);
  }

  const affectedIds = ((updatedRows ?? []) as Array<{ id: string }>).map((g) => g.id);
  if (affectedIds.length === 0) {
    return { restoredCount: 0 };
  }

  await Promise.all([
    invalidatePublicCaches({ lobby: true, feed: true }),
    recordAdminAuditLog(adminClient, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: "room.bulk_restore",
      targetType: "group",
      targetId: null,
      metadata: { restoredCount: affectedIds.length, groupIds: affectedIds },
      req,
    }),
  ]);

  return { restoredCount: affectedIds.length };
}

export async function bulkHardDeleteAdminRooms(
  adminClient: AdminClient,
  actor: AdminSession,
  groupIds: string[],
  req?: Request,
  options?: { skipAudit?: boolean },
): Promise<{ deletedCount: number; mediaCount: number }> {
  assertSuperAdminForHardDelete(actor);
  const uniqueIds = Array.from(new Set(groupIds.filter((id) => UUID_RE.test(id)))).slice(0, 50);
  if (uniqueIds.length === 0) {
    throw new AppError("INVALID_GROUP_IDS", "Vui lòng chọn ít nhất một phòng hợp lệ.", 400);
  }

  const [{ data: groups }, { data: photos }] = await Promise.all([
    adminClient
      .from("groups")
      .select("id, name, cover_storage_path")
      .in("id", uniqueIds),
    adminClient
      .from("lunch_photos")
      .select("storage_path, thumbnail_storage_path")
      .in("group_id", uniqueIds),
  ]);

  const foundGroups = (groups ?? []) as Array<{
    id: string;
    name: string;
    cover_storage_path: string | null;
  }>;
  if (foundGroups.length === 0) {
    return { deletedCount: 0, mediaCount: 0 };
  }

  const foundIds = foundGroups.map((g) => g.id);
  const { error } = await adminClient.from("groups").delete().in("id", foundIds);
  if (error) {
    throw new AppError("ADMIN_ROOM_BULK_DELETE_FAILED", "Không thể xóa vĩnh viễn hàng loạt phòng.", 500);
  }

  const keySet = new Set<string>();
  for (const g of foundGroups) {
    if (g.cover_storage_path) keySet.add(g.cover_storage_path);
  }
  for (const p of (photos ?? []) as Array<{
    storage_path?: string | null;
    thumbnail_storage_path?: string | null;
  }>) {
    if (p.storage_path) keySet.add(p.storage_path);
    if (p.thumbnail_storage_path) keySet.add(p.thumbnail_storage_path);
  }

  if (keySet.size > 0) {
    const keys = Array.from(keySet);
    runInBackground(() => deleteObjectsFromR2InBatches(keys, 10));
  }

  await Promise.all([
    invalidatePublicCaches({ lobby: true, feed: true }),
    options?.skipAudit
      ? Promise.resolve()
      : recordAdminAuditLog(adminClient, {
          actorUserId: actor.userId,
          actorEmail: actor.email,
          action: "room.bulk_hard_delete",
          targetType: "group",
          targetId: null,
          metadata: {
            deletedCount: foundIds.length,
            groupIds: foundIds,
            r2KeysQueued: keySet.size,
          },
          req,
        }),
  ]);

  return { deletedCount: foundIds.length, mediaCount: keySet.size };
}

export async function purgeTrashedAdminRooms(
  adminClient: AdminClient,
  actor: AdminSession,
  olderThanDays: number,
  req?: Request,
): Promise<{ deletedCount: number; mediaCount: number }> {
  assertSuperAdminForHardDelete(actor);
  const safeDays = Math.max(0, Math.min(365, Math.floor(olderThanDays)));
  const cutoffIso = new Date(Date.now() - safeDays * 24 * 60 * 60 * 1000).toISOString();

  const { data: trashedGroups, error } = await adminClient
    .from("groups")
    .select("id")
    .not("deleted_at", "is", null)
    .lte("deleted_at", cutoffIso)
    .limit(100);

  if (error) {
    throw new AppError("ADMIN_PURGE_TRASH_FAILED", "Không thể tìm phòng trong thùng rác để dọn.", 500);
  }

  const ids = ((trashedGroups ?? []) as Array<{ id: string }>).map((g) => g.id);
  if (ids.length === 0) {
    return { deletedCount: 0, mediaCount: 0 };
  }

  const res = await bulkHardDeleteAdminRooms(adminClient, actor, ids, req, { skipAudit: true });
  await recordAdminAuditLog(adminClient, {
    actorUserId: actor.userId,
    actorEmail: actor.email,
    action: "room.purge_trash",
    targetType: "group",
    targetId: null,
    metadata: {
      olderThanDays: safeDays,
      cutoffIso,
      deletedCount: res.deletedCount,
      mediaCount: res.mediaCount,
    },
    req,
  });

  return res;
}


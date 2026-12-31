import crypto from "node:crypto";
import { AppError } from "@/lib/data/repository";
import { AVATAR_URL_TTL, COVER_URL_TTL, POST_PHOTO_URL_TTL } from "@/lib/data/supabase/mappers";
import { isVideoMime, type MediaKind } from "@/lib/domain/media";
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
} from "@/lib/storage/r2";
import type { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { broadcastRoomSyncEvent } from "@/lib/supabase/realtime-broadcast";
import {
  ADMIN_ROOM_BULK_LIMIT,
  ADMIN_ROOM_PURGE_LIMIT,
  bulkHardDeleteAdminRooms,
  bulkRestoreAdminRooms,
  bulkSoftDeleteAdminRooms,
  hardDeleteAdminRoom,
  purgeTrashedAdminRooms,
  restoreAdminRoomById,
  softDeleteAdminRoom,
} from "./admin-rooms-trash";

export {
  ADMIN_ROOM_BULK_LIMIT,
  ADMIN_ROOM_PURGE_LIMIT,
  bulkHardDeleteAdminRooms,
  bulkRestoreAdminRooms,
  bulkSoftDeleteAdminRooms,
  hardDeleteAdminRoom,
  purgeTrashedAdminRooms,
  softDeleteAdminRoom,
};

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
  trashedPhotoCount?: number;
  likeCount: number;
  commentCount: number;
  trashedCommentCount?: number;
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
  mimeType: string;
  mediaType: MediaKind;
  durationSeconds?: number | null;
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
    trashedPhotoCount?: number;
    likeCount: number;
    commentCount: number;
    trashedCommentCount?: number;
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

function isMissingRpcError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return (
    error.code === "42883" ||
    error.code === "PGRST202" ||
    /could not find the function|does not exist/i.test(error.message ?? "")
  );
}

function decodeOffsetCursor(cursor: string | null | undefined): number {
  if (!cursor) return 0;
  const match = /^off:(\d+)$/.exec(cursor.trim());
  if (!match) return 0;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 0;
}

export async function listAdminRooms(
  adminClient: AdminClient,
  options: ListAdminRoomsOptions = {},
): Promise<PaginatedResult<AdminRoomListItem>> {
  const sort: AdminRoomsSort = options.sort ?? "newest";
  const limit = clampPageLimit(options.limit, 20, 40);
  const nowIso = new Date().toISOString();
  const rawQ = options.q?.trim() ?? "";

  // Ưu tiên RPC SQL sắp xếp & phân trang trên toàn bộ tập dữ liệu (migration 0021)
  const useOffsetRpc = sort !== "newest" || (options.cursor?.startsWith("off:") ?? false) || !options.cursor;
  if (useOffsetRpc) {
    const offset = decodeOffsetCursor(options.cursor);
    const rpcRes = await adminClient.rpc("rpc_admin_list_rooms", {
      p_status: options.status ?? "all",
      p_visibility: options.visibility ?? "all",
      p_query: rawQ || null,
      p_sort: sort,
      p_offset: offset,
      p_limit: limit,
    });

    if (!rpcRes.error && Array.isArray(rpcRes.data)) {
      const rows = rpcRes.data as Array<{
        id: string;
        name: string;
        visibility: RoomVisibility;
        has_password: boolean | null;
        meeting_label: string | null;
        cover_storage_path: string | null;
        created_by: string;
        expires_at: string | null;
        deleted_at: string | null;
        deleted_by: string | null;
        created_at: string;
        member_count: number | string;
        photo_count: number | string;
        trashed_photo_count: number | string;
        like_count?: number | string;
        comment_count: number | string;
        trashed_comment_count: number | string;
        total_count: number | string;
      }>;

      if (rows.length === 0) {
        return { items: [], nextCursor: null, hasMore: false };
      }

      const profileIds = Array.from(
        new Set(
          [
            ...rows.map((g) => g.created_by),
            ...rows.map((g) => g.deleted_by ?? ""),
          ].filter(Boolean),
        ),
      );
      const [{ data: creatorRows }, coverUrls] = await Promise.all([
        profileIds.length > 0
          ? adminClient
              .from("profiles")
              .select("id, display_name, email")
              .in("id", profileIds)
          : Promise.resolve({ data: [] }),
        Promise.all(
          rows.map((g) =>
            g.cover_storage_path
              ? createPresignedR2Url(g.cover_storage_path, COVER_URL_TTL).catch(() => "")
              : Promise.resolve(""),
          ),
        ),
      ]);
      const creatorMap = new Map(
        (
          (creatorRows ?? []) as Array<{
            id: string;
            display_name: string | null;
            email: string | null;
          }>
        ).map((c) => [c.id, c]),
      );

      const totalCount = Number(rows[0]?.total_count ?? rows.length);
      const hasMore = offset + rows.length < totalCount;
      const nextCursor = hasMore ? `off:${offset + rows.length}` : null;

      const items: AdminRoomListItem[] = rows.map((g, idx) => {
        const creator = creatorMap.get(g.created_by);
        const deleter = g.deleted_by ? creatorMap.get(g.deleted_by) : null;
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
          memberCount: Number(g.member_count ?? 0),
          photoCount: Number(g.photo_count ?? 0),
          trashedPhotoCount: Number(g.trashed_photo_count ?? 0),
          likeCount: Number(g.like_count ?? 0),
          commentCount: Number(g.comment_count ?? 0),
          trashedCommentCount: Number(g.trashed_comment_count ?? 0),
          expiresAt,
          isExpired: isRoomExpired(expiresAt),
          deletedAt: g.deleted_at ?? null,
          deletedBy: g.deleted_by ?? null,
          deletedByName: deleter?.display_name?.trim() || deleter?.email?.trim() || null,
          isDeleted: Boolean(g.deleted_at),
          createdAt: g.created_at,
        };
      });

      return { items, nextCursor, hasMore };
    }

    if (rpcRes.error && !isMissingRpcError(rpcRes.error)) {
      throw new AppError("ADMIN_ROOMS_QUERY_FAILED", "Không thể tải danh sách phòng.", 500);
    }
  }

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

  // Fallback trước migration 0021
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
      .is("deleted_at", null)
      .gt("expires_at", nowIso)
      .order("expires_at", { ascending: true })
      .order("id", { ascending: false })
      .limit(limit);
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
    (async () => {
      const first = await adminClient
        .from("lunch_photos")
        .select(
          "id, uploaded_by, caption, location_label, mime_type, duration_seconds, size_bytes, storage_path, thumbnail_storage_path, deleted_at, deleted_by, created_at, photo_likes(count)",
        )
        .eq("group_id", groupId)
        .order("created_at", { ascending: false })
        .limit(40);
      if (first.error && (first.error.code === "42703" || /duration_seconds/i.test(first.error.message || ""))) {
        return adminClient
          .from("lunch_photos")
          .select(
            "id, uploaded_by, caption, location_label, mime_type, size_bytes, storage_path, thumbnail_storage_path, deleted_at, deleted_by, created_at, photo_likes(count)",
          )
          .eq("group_id", groupId)
          .order("created_at", { ascending: false })
          .limit(40);
      }
      return first;
    })(),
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
  const photoRows = (photosRes.data ?? []) as unknown as Array<{
    id: string;
    uploaded_by: string;
    caption: string | null;
    location_label: string | null;
    mime_type: string;
    duration_seconds?: number | null;
    size_bytes: number;
    storage_path: string;
    thumbnail_storage_path: string | null;
    deleted_at: string | null;
    deleted_by: string | null;
    created_at: string;
    photo_likes?: Array<{ count?: number | string; user_id?: string }> | null;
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
        return { id: p.id, signedUrl, thumbnailUrl: thumbUrl };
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
      const mediaType: MediaKind = isVideoMime(p.mime_type) ? "video" : "image";
      return {
        id: p.id,
        uploadedBy: p.uploaded_by,
        uploadedByName: profileMap.get(p.uploaded_by)?.display_name?.trim() || "Thành viên",
        caption: p.caption,
        locationLabel: p.location_label,
        mimeType: p.mime_type,
        mediaType,
        durationSeconds:
          typeof p.duration_seconds === "number" && Number.isFinite(p.duration_seconds)
            ? Math.max(0, Math.round(p.duration_seconds))
            : null,
        sizeBytes: p.size_bytes,
        likeCount: Array.isArray(p.photo_likes)
          ? Number(p.photo_likes[0]?.count ?? p.photo_likes.length)
          : 0,
        signedUrl: urls?.signedUrl ?? "",
        thumbnailUrl:
          mediaType === "video"
            ? urls?.thumbnailUrl ?? ""
            : urls?.thumbnailUrl || urls?.signedUrl || "",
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
    const { error: rmPwErr } = await adminClient
      .from("group_secrets")
      .delete()
      .eq("group_id", groupId);
    if (rmPwErr) {
      throw new AppError("ROOM_PASSWORD_REMOVE_FAILED", "Không thể gỡ mật khẩu phòng.", 500);
    }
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
  runInBackground(() => broadcastRoomSyncEvent(groupId, { kind: "room_updated" }));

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

  const { error: delErr } = await adminClient
    .from("group_members")
    .delete()
    .eq("group_id", groupId)
    .eq("user_id", targetUserId);
  if (delErr) {
    throw new AppError("MEMBER_REMOVE_FAILED", "Không thể gỡ thành viên khỏi phòng.", 500);
  }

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
  runInBackground(() =>
    broadcastRoomSyncEvent(groupId, { kind: "member_removed", userId: targetUserId }),
  );

  return getAdminRoomDetail(adminClient, groupId);
}

function mapTransferOwnerError(error: { message?: string; code?: string }): AppError {
  const msg = error.message || "";
  if (msg.includes("GROUP_NOT_FOUND")) {
    return new AppError("GROUP_NOT_FOUND", "Không tìm thấy phòng.", 404);
  }
  if (msg.includes("GROUP_DELETED")) {
    return new AppError("GROUP_DELETED", "Không thể chuyển quyền chủ phòng đang ở thùng rác.", 409);
  }
  if (msg.includes("TARGET_USER_NOT_FOUND")) {
    return new AppError("USER_NOT_FOUND", "Không tìm thấy người dùng nhận quyền.", 404);
  }
  if (msg.includes("TARGET_USER_DELETED")) {
    return new AppError("TARGET_USER_DELETED", "Không thể chuyển quyền cho tài khoản đã bị xóa.", 409);
  }
  if (msg.includes("TARGET_USER_BANNED")) {
    return new AppError("TARGET_USER_BANNED", "Không thể chuyển quyền cho tài khoản đang bị khóa.", 409);
  }
  if (msg.includes("GROUP_MEMBER_NOT_FOUND")) {
    return new AppError("MEMBER_NOT_FOUND", "Người nhận quyền phải là thành viên của phòng.", 400);
  }
  return new AppError("OWNER_TRANSFER_FAILED", "Không thể chuyển quyền chủ phòng. Vui lòng thử lại.", 500);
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

  const rpcRes = await adminClient.rpc("rpc_transfer_room_owner", {
    p_group_id: groupId,
    p_new_owner_user_id: newOwnerUserId,
  });

  if (rpcRes.error) {
    if (isMissingRpcError(rpcRes.error)) {
      throw new AppError(
        "MIGRATION_REQUIRED",
        "Vui lòng chạy migration 0021_data_integrity_realtime_and_admin_rpcs.sql trên Supabase để chuyển quyền chủ phòng an toàn.",
        503,
      );
    }
    throw mapTransferOwnerError(rpcRes.error);
  }

  const row = (Array.isArray(rpcRes.data) ? rpcRes.data[0] : rpcRes.data) as
    | { previous_owner_id?: string | null; new_owner_id?: string; changed?: boolean }
    | null;

  if (row?.changed) {
    await Promise.all([
      invalidatePublicCaches({ lobby: true }),
      recordAdminAuditLog(adminClient, {
        actorUserId: actor.userId,
        actorEmail: actor.email,
        action: "room.owner.transfer",
        targetType: "group",
        targetId: groupId,
        metadata: {
          previousOwnerUserId: row.previous_owner_id ?? null,
          newOwnerUserId: row.new_owner_id ?? newOwnerUserId,
        },
        req,
      }),
    ]);
    runInBackground(() =>
      broadcastRoomSyncEvent(groupId, { kind: "owner_transferred", newOwnerUserId }),
    );
  }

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

  const token = crypto.randomBytes(16).toString("hex");
  const ttlSeconds = 365 * 24 * 60 * 60;
  const rpcRes = await adminClient.rpc("rpc_rotate_group_invite", {
    p_group_id: groupId,
    p_actor_user_id: actor.userId,
    p_token: token,
    p_ttl_seconds: ttlSeconds,
    p_require_owner: false,
  });

  if (rpcRes.error) {
    if (!isMissingRpcError(rpcRes.error)) {
      if (rpcRes.error.message?.includes("GROUP_DELETED")) {
        throw new AppError("GROUP_DELETED", "Không thể tạo link mời cho phòng đang ở thùng rác.", 409);
      }
      if (rpcRes.error.message?.includes("GROUP_NOT_FOUND")) {
        throw new AppError("GROUP_NOT_FOUND", "Không tìm thấy phòng.", 404);
      }
      throw new AppError("INVITE_CREATE_FAILED", "Không thể tạo link mời mới.", 500);
    }

    const { data: grpRow, error: grpErr } = await adminClient
      .from("groups")
      .select("id, deleted_at")
      .eq("id", groupId)
      .maybeSingle();
    if (grpErr) {
      throw new AppError("INVITE_CREATE_FAILED", "Không thể kiểm tra phòng.", 500);
    }
    if (!grpRow) {
      throw new AppError("GROUP_NOT_FOUND", "Không tìm thấy phòng.", 404);
    }
    if ((grpRow as { deleted_at?: string | null }).deleted_at) {
      throw new AppError("GROUP_DELETED", "Không thể tạo link mời cho phòng đang ở thùng rác.", 409);
    }

    const { error: revokeErr } = await adminClient
      .from("group_invites")
      .update({ revoked_at: new Date().toISOString() })
      .eq("group_id", groupId)
      .is("revoked_at", null);
    if (revokeErr) {
      throw new AppError("INVITE_REVOKE_FAILED", "Không thể thu hồi link mời cũ.", 500);
    }

    const { error: insertErr } = await adminClient.from("group_invites").insert({
      group_id: groupId,
      token,
      created_by: actor.userId,
      expires_at: new Date(Date.now() + ttlSeconds * 1000).toISOString(),
    });
    if (insertErr) {
      throw new AppError("INVITE_CREATE_FAILED", "Không thể tạo link mời mới.", 500);
    }
  }

  await recordAdminAuditLog(adminClient, {
    actorUserId: actor.userId,
    actorEmail: actor.email,
    action: "room.invite.create",
    targetType: "group",
    targetId: groupId,
    req,
  });
  runInBackground(() => broadcastRoomSyncEvent(groupId, { kind: "room_updated" }));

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

  const { error: revokeErr } = await adminClient
    .from("group_invites")
    .update({ revoked_at: new Date().toISOString() })
    .eq("group_id", groupId)
    .is("revoked_at", null);
  if (revokeErr) {
    throw new AppError("INVITE_REVOKE_FAILED", "Không thể thu hồi link mời.", 500);
  }

  await recordAdminAuditLog(adminClient, {
    actorUserId: actor.userId,
    actorEmail: actor.email,
    action: "room.invite.revoke",
    targetType: "group",
    targetId: groupId,
    req,
  });
  runInBackground(() => broadcastRoomSyncEvent(groupId, { kind: "room_updated" }));

  return getAdminRoomDetail(adminClient, groupId);
}

export async function restoreAdminRoom(
  adminClient: AdminClient,
  actor: AdminSession,
  groupId: string,
  req?: Request,
): Promise<AdminRoomDetailDto> {
  await restoreAdminRoomById(adminClient, actor, groupId, req);
  return getAdminRoomDetail(adminClient, groupId);
}

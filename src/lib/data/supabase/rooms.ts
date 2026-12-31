import crypto from "node:crypto";
import { sanitizeAndCompressImage } from "../../domain/image-sanitizer";
import {
  clampPageLimit,
  decodeTimeIdCursor,
  encodeTimeIdCursor,
  sanitizeSearchToken,
} from "../../domain/pagination";
import { buildDefaultRoomName } from "../../domain/room-defaults";
import { isRoomExpired } from "../../domain/room-expiry";
import { getVietnamDateString } from "../../domain/timezone";
import type {
  Group,
  GroupInvite,
  GroupMember,
  GroupOverviewPayload,
  GroupRole,
  GroupSummary,
  GroupSwitcherItem,
  InvitePreview,
  PaginatedResult,
  RoomComment,
  RoomHubPayload,
} from "../../domain/types";
import { getSupabaseServiceRoleKey, isSupabaseConfigured } from "../../env";
import {
  invalidatePublicCaches,
  invalidateUserFeedCache,
} from "../../redis/app-cache";
import {
  hashRoomPassword,
  ROOM_PASSWORD_MAX_LENGTH,
  ROOM_PASSWORD_MIN_LENGTH,
  verifyRoomPassword,
} from "../../security/room-password";
import {
  buildCoverObjectKey,
  deleteObjectFromR2,
  uploadBufferToR2,
} from "../../storage/r2";
import { broadcastRoomSyncEvent } from "../../supabase/realtime-broadcast";
import {
  AppError,
  type CreateGroupInput,
  type ListMyGroupsOptions,
  type UpdateGroupInput,
} from "../repository";
import { type SupabaseRepoContext } from "./context";
import {
  type DbCommentRow,
  type DbGroupRow,
  mapGroup,
  mapRpcError,
  maskGroupLocationForNonMember,
  signGroupCover,
} from "./mappers";
import {
  type DbPhotoWithLikesRow,
  extractEmbeddedPhotoLikes,
  queryLunchPhotosWithMediaFallback,
  ROOM_COMMENT_SELECT_COLUMNS,
  signR2Photos,
} from "./social-photos";

export {
  listLobbyRoomsPage,
  listPublicPhotoFeedPage,
  warmLobbyPage1CacheIfStale,
} from "./lobby-feed";

const GROUP_SELECT_COLUMNS =
  "id, name, created_by, visibility, cover_storage_path, has_password, expires_at, meeting_lat, meeting_lng, meeting_label, created_at, updated_at";
const GROUP_MEMBER_SELECT_COLUMNS = "id, group_id, user_id, role, joined_at";
const GROUP_INVITE_SELECT_COLUMNS =
  "id, group_id, token, created_by, expires_at, revoked_at, created_at";

const INVITE_TTL_MS = 365 * 24 * 60 * 60 * 1000;

export async function previewInvite(
  ctx: SupabaseRepoContext,
  token: string,
): Promise<InvitePreview> {
  if (!isSupabaseConfigured()) return { status: "not_found" };
  const { data, error } = await ctx.callPublicRpc("rpc_preview_invite", { p_token: token });
  if (error) {
    return { status: "not_found" };
  }
  return data as InvitePreview;
}

export async function joinGroupByInvite(
  ctx: SupabaseRepoContext,
  token: string,
): Promise<{ groupId: string }> {
  const { user } = await ctx.requireUser();
  const { data, error } = await ctx.callAuthenticatedRpc("rpc_join_group_by_invite", {
    p_token: token,
  });
  if (error) throw mapRpcError(error);
  await Promise.all([
    invalidatePublicCaches({ lobby: true }),
    invalidateUserFeedCache(user.id),
  ]);
  return { groupId: data as string };
}

export async function joinGroup(
  ctx: SupabaseRepoContext,
  groupId: string,
  password?: string | null,
): Promise<{ groupId: string }> {
  const { supabase, user } = await ctx.requireUser();

  const { data: rpcRows, error: grpErr } = await ctx.callViewerRpc(
    "rpc_get_lobby_group",
    { p_group_id: groupId },
    user.id,
  );
  const groupRow = (Array.isArray(rpcRows) ? rpcRows[0] : rpcRows) as
    | { id: string; visibility: string; expires_at: string; has_password?: boolean }
    | null;

  if (grpErr) throw mapRpcError(grpErr);
  if (!groupRow) {
    throw new AppError("GROUP_NOT_FOUND", "Không tìm thấy phòng này.", 404);
  }

  const typedGroup = groupRow as {
    id: string;
    visibility: string;
    expires_at: string;
    has_password?: boolean;
  };

  if (typedGroup.visibility === "public") {
    const { data, error } = await ctx.callAuthenticatedRpc("rpc_join_public_group", {
      p_group_id: groupId,
    });
    if (error) throw mapRpcError(error);
    await Promise.all([
      invalidatePublicCaches({ lobby: true }),
      invalidateUserFeedCache(user.id),
    ]);
    return { groupId: data as string };
  }

  // Phòng riêng tư: kiểm tra xem đã là thành viên chưa
  const { data: existingMembership } = await supabase
    .from("group_members")
    .select("role")
    .eq("group_id", groupId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (existingMembership) {
    return { groupId };
  }

  if (isRoomExpired(typedGroup.expires_at)) {
    throw new AppError(
      "ROOM_CLOSED",
      "Phòng đã đóng trên sảnh công khai. Vui lòng dùng link mời từ chủ phòng.",
      403,
    );
  }

  if (!getSupabaseServiceRoleKey()) {
    throw new AppError(
      "SERVICE_UNAVAILABLE",
      "Tính năng mở khóa phòng bằng mật khẩu tạm chưa khả dụng.",
      503,
    );
  }

  const normalizedPassword = (password ?? "").trim();
  if (!normalizedPassword) {
    throw new AppError("ROOM_PASSWORD_REQUIRED", "Vui lòng nhập mật khẩu phòng.", 400);
  }

  const admin = ctx.getAdminClient();
  const { data: secretRow, error: secretErr } = await admin
    .from("group_secrets")
    .select("password_hash")
    .eq("group_id", groupId)
    .maybeSingle();

  if (secretErr) {
    throw mapRpcError(secretErr);
  }
  if (!secretRow?.password_hash) {
    throw new AppError(
      "ROOM_PASSWORD_NOT_SET",
      "Phòng riêng tư này chưa đặt mật khẩu. Vui lòng dùng link mời từ chủ phòng.",
      403,
    );
  }

  const matched = await verifyRoomPassword(normalizedPassword, secretRow.password_hash);
  if (!matched) {
    throw new AppError("INVALID_ROOM_PASSWORD", "Mật khẩu phòng chưa đúng. Vui lòng thử lại.", 403);
  }

  const { error: insertErr } = await admin
    .from("group_members")
    .upsert(
      { group_id: groupId, user_id: user.id, role: "member" },
      { onConflict: "group_id,user_id", ignoreDuplicates: true },
    );

  if (insertErr) throw mapRpcError(insertErr);

  await invalidatePublicCaches({ lobby: true });
  return { groupId };
}

export async function listMyGroupSwitcher(
  ctx: SupabaseRepoContext,
): Promise<GroupSwitcherItem[]> {
  if (!isSupabaseConfigured()) return [];
  const { supabase, user } = await ctx.readAuthContext();
  if (!user || !user.email_confirmed_at) return [];

  const { data: memberships, error } = await supabase
    .from("group_members")
    .select("groups!inner(id, name, deleted_at, member_totals:group_members(count))")
    .eq("user_id", user.id)
    .is("groups.deleted_at", null);

  if (error) throw mapRpcError(error);

  type SwitcherGroupRow = {
    id: string;
    name: string;
    member_totals: { count: number }[];
  };

  const items: GroupSwitcherItem[] = [];
  for (const membership of memberships ?? []) {
    const room = membership.groups as unknown as SwitcherGroupRow | null;
    if (!room) continue;
    items.push({
      id: room.id,
      name: room.name,
      memberCount: room.member_totals[0]?.count ?? 1,
    });
  }
  return items;
}

export async function listMyGroupsPage(
  ctx: SupabaseRepoContext,
  options: ListMyGroupsOptions = {},
): Promise<PaginatedResult<GroupSummary>> {
  const { supabase, user } = await ctx.requireUser();
  const limit = clampPageLimit(options.limit, 12, 30);
  const qToken = options.q ? sanitizeSearchToken(options.q) : "";
  const pinnedOnly = Boolean(options.pinnedOnly);
  const rawCursor = options.cursor?.trim() || null;

  type RoomWithSummary = DbGroupRow & {
    member_totals: { count: number }[];
  };
  type MembershipPageRow = {
    id: string;
    joined_at: string;
    pinned_at?: string | null;
    role: string;
    groups: unknown;
  };

  const mapRowToSummary = (membership: MembershipPageRow): GroupSummary | null => {
    const room = membership.groups as RoomWithSummary | null;
    if (!room) return null;
    const pinnedAt = membership.pinned_at ?? null;
    return {
      group: mapGroup(room),
      role: membership.role as GroupRole,
      memberCount: room.member_totals[0]?.count ?? 1,
      pinnedAt,
      isPinned: Boolean(pinnedAt),
    };
  };

  const isPinnedMissingError = (err: { code?: string; message?: string } | null | undefined) =>
    Boolean(err && (err.code === "42703" || /pinned_at/i.test(err.message || "")));

  const runLegacyQuery = async (legacyCursorToken: string | null): Promise<PaginatedResult<GroupSummary>> => {
    if (pinnedOnly) {
      return { items: [], nextCursor: null, hasMore: false };
    }
    const cursor = decodeTimeIdCursor(legacyCursorToken);
    let query = supabase
      .from("group_members")
      .select(
        `id, joined_at, role, groups!inner(${GROUP_SELECT_COLUMNS}, member_totals:group_members(count))`,
      )
      .eq("user_id", user.id)
      .is("groups.deleted_at", null);

    if (qToken) {
      query = query.ilike("groups.name", `%${qToken}%`);
    }
    if (cursor) {
      query = query.or(
        `joined_at.lt."${cursor.ts}",and(joined_at.eq."${cursor.ts}",id.lt."${cursor.id}")`,
      );
    }

    const { data: memberships, error } = await query
      .order("joined_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(limit + 1);

    if (error) throw mapRpcError(error);

    const rows = (memberships ?? []) as MembershipPageRow[];
    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const lastRow = pageRows[pageRows.length - 1];
    const nextCursor =
      hasMore && lastRow ? encodeTimeIdCursor(lastRow.joined_at, lastRow.id) : null;

    const items = pageRows.map(mapRowToSummary).filter((x): x is GroupSummary => x !== null);
    return { items, nextCursor, hasMore };
  };

  const phase: "pinned" | "unpinned" =
    rawCursor && rawCursor.startsWith("u:") ? "unpinned" : "pinned";
  const phaseCursorStr = rawCursor
    ? rawCursor.startsWith("p:") || rawCursor.startsWith("u:")
      ? rawCursor.slice(2)
      : rawCursor
    : null;
  const phaseCursor = decodeTimeIdCursor(phaseCursorStr);

  if (phase === "pinned") {
    let pinnedQuery = supabase
      .from("group_members")
      .select(
        `id, joined_at, pinned_at, role, groups!inner(${GROUP_SELECT_COLUMNS}, member_totals:group_members(count))`,
      )
      .eq("user_id", user.id)
      .is("groups.deleted_at", null)
      .not("pinned_at", "is", null);

    if (qToken) {
      pinnedQuery = pinnedQuery.ilike("groups.name", `%${qToken}%`);
    }
    if (phaseCursor) {
      pinnedQuery = pinnedQuery.or(
        `pinned_at.lt."${phaseCursor.ts}",and(pinned_at.eq."${phaseCursor.ts}",id.lt."${phaseCursor.id}")`,
      );
    }

    const { data: pinnedData, error: pinnedErr } = await pinnedQuery
      .order("pinned_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(limit + 1);

    if (pinnedErr) {
      if (isPinnedMissingError(pinnedErr)) {
        return runLegacyQuery(phaseCursorStr);
      }
      throw mapRpcError(pinnedErr);
    }

    const pinnedRows = (pinnedData ?? []) as MembershipPageRow[];
    if (pinnedRows.length > limit || pinnedOnly) {
      const hasMore = pinnedRows.length > limit;
      const pageRows = hasMore ? pinnedRows.slice(0, limit) : pinnedRows;
      const lastRow = pageRows[pageRows.length - 1];
      const nextCursor =
        hasMore && lastRow && lastRow.pinned_at
          ? `p:${encodeTimeIdCursor(lastRow.pinned_at, lastRow.id)}`
          : null;
      return {
        items: pageRows.map(mapRowToSummary).filter((x): x is GroupSummary => x !== null),
        nextCursor,
        hasMore,
      };
    }

    const remaining = limit - pinnedRows.length;
    let unpinnedQuery = supabase
      .from("group_members")
      .select(
        `id, joined_at, pinned_at, role, groups!inner(${GROUP_SELECT_COLUMNS}, member_totals:group_members(count))`,
      )
      .eq("user_id", user.id)
      .is("groups.deleted_at", null)
      .is("pinned_at", null);

    if (qToken) {
      unpinnedQuery = unpinnedQuery.ilike("groups.name", `%${qToken}%`);
    }

    const { data: unpinnedData, error: unpinnedErr } = await unpinnedQuery
      .order("joined_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(remaining + 1);

    if (unpinnedErr) throw mapRpcError(unpinnedErr);

    const unpinnedRows = (unpinnedData ?? []) as MembershipPageRow[];
    const hasMoreUnpinned = unpinnedRows.length > remaining;
    const takeUnpinned = hasMoreUnpinned ? unpinnedRows.slice(0, remaining) : unpinnedRows;
    const lastUnpinned = takeUnpinned[takeUnpinned.length - 1];
    const nextCursor =
      hasMoreUnpinned && lastUnpinned
        ? `u:${encodeTimeIdCursor(lastUnpinned.joined_at, lastUnpinned.id)}`
        : null;

    return {
      items: [...pinnedRows, ...takeUnpinned]
        .map(mapRowToSummary)
        .filter((x): x is GroupSummary => x !== null),
      nextCursor,
      hasMore: hasMoreUnpinned,
    };
  }

  let unpinnedQuery = supabase
    .from("group_members")
    .select(
      `id, joined_at, pinned_at, role, groups!inner(${GROUP_SELECT_COLUMNS}, member_totals:group_members(count))`,
    )
    .eq("user_id", user.id)
    .is("groups.deleted_at", null)
    .is("pinned_at", null);

  if (qToken) {
    unpinnedQuery = unpinnedQuery.ilike("groups.name", `%${qToken}%`);
  }
  if (phaseCursor) {
    unpinnedQuery = unpinnedQuery.or(
      `joined_at.lt."${phaseCursor.ts}",and(joined_at.eq."${phaseCursor.ts}",id.lt."${phaseCursor.id}")`,
    );
  }

  const { data: unpinnedData, error: unpinnedErr } = await unpinnedQuery
    .order("joined_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit + 1);

  if (unpinnedErr) {
    if (isPinnedMissingError(unpinnedErr)) {
      return runLegacyQuery(phaseCursorStr);
    }
    throw mapRpcError(unpinnedErr);
  }

  const rows = (unpinnedData ?? []) as MembershipPageRow[];
  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const lastRow = pageRows[pageRows.length - 1];
  const nextCursor =
    hasMore && lastRow ? `u:${encodeTimeIdCursor(lastRow.joined_at, lastRow.id)}` : null;

  return {
    items: pageRows.map(mapRowToSummary).filter((x): x is GroupSummary => x !== null),
    nextCursor,
    hasMore,
  };
}

export async function togglePinGroup(
  ctx: SupabaseRepoContext,
  groupId: string,
  pinned: boolean,
): Promise<{ groupId: string; pinnedAt: string | null }> {
  const { userId } = await ctx.requireMemberRole(groupId);
  const pinnedAt = pinned ? new Date().toISOString() : null;
  const admin = ctx.getAdminClient();
  const { error } = await admin
    .from("group_members")
    .update({ pinned_at: pinnedAt })
    .eq("group_id", groupId)
    .eq("user_id", userId);

  if (error) {
    if (error.code === "42703" || /pinned_at/i.test(error.message || "")) {
      throw new AppError(
        "MIGRATION_0024_REQUIRED",
        "Tính năng ghim phòng cần chạy migration 0024 trên Supabase.",
        409,
      );
    }
    throw mapRpcError(error);
  }

  return { groupId, pinnedAt };
}

export async function createGroup(
  ctx: SupabaseRepoContext,
  input: CreateGroupInput,
): Promise<Group> {
  const hasLat = typeof input.meetingLat === "number" && Number.isFinite(input.meetingLat);
  const hasLng = typeof input.meetingLng === "number" && Number.isFinite(input.meetingLng);
  if (hasLat !== hasLng) {
    throw new AppError("INVALID_COORDS", "Tọa độ vị trí không hợp lệ.", 400);
  }
  const meetingLat = hasLat ? input.meetingLat! : null;
  const meetingLng = hasLng ? input.meetingLng! : null;

  const visibility = input.visibility === "private" ? "private" : "public";
  const trimmedPassword = (input.roomPassword ?? "").trim();
  let passwordHash: string | null = null;

  if (visibility === "private") {
    if (
      trimmedPassword.length < ROOM_PASSWORD_MIN_LENGTH ||
      trimmedPassword.length > ROOM_PASSWORD_MAX_LENGTH
    ) {
      throw new AppError(
        "ROOM_PASSWORD_REQUIRED",
        `Phòng riêng tư cần đặt mật khẩu từ ${ROOM_PASSWORD_MIN_LENGTH} đến ${ROOM_PASSWORD_MAX_LENGTH} ký tự.`,
        400,
      );
    }
    passwordHash = await hashRoomPassword(trimmedPassword);
  }

  const [{ supabase, user }, sanitized] = await Promise.all([
    ctx.requireUser(),
    sanitizeAndCompressImage(input.coverBuffer),
  ]);

  let resolvedName = (input.name ?? "").trim().slice(0, 80);
  if (!resolvedName) {
    const profile = await ctx.loadAndSyncProfileForUser(supabase, user).catch(() => null);
    resolvedName = buildDefaultRoomName(profile?.displayName);
  }

  const groupId = crypto.randomUUID();
  const coverKey = buildCoverObjectKey(groupId);

  const [rpcOutcome, uploadOutcome] = await Promise.allSettled([
    ctx.callAuthenticatedRpc("rpc_create_group", {
      p_name: resolvedName,
      p_meeting_lat: meetingLat,
      p_meeting_lng: meetingLng,
      p_meeting_label: input.meetingLabel?.trim() || null,
      p_visibility: visibility,
      p_description: null,
      p_group_id: groupId,
      p_cover_storage_path: coverKey,
      p_password_hash: passwordHash,
    }),
    uploadBufferToR2(coverKey, sanitized.buffer, sanitized.mimeType),
  ]);

  if (rpcOutcome.status === "rejected" || rpcOutcome.value.error) {
    if (uploadOutcome.status === "fulfilled") {
      await deleteObjectFromR2(coverKey).catch(() => {});
    }
    if (rpcOutcome.status === "rejected") {
      throw rpcOutcome.reason;
    }
    throw mapRpcError(rpcOutcome.value.error!);
  }

  const createdRow = rpcOutcome.value.data as DbGroupRow;
  if (uploadOutcome.status === "rejected") {
    await ctx
      .getAdminClient()
      .from("groups")
      .delete()
      .eq("id", createdRow.id)
      .then(undefined, () => {});
    throw uploadOutcome.reason;
  }

  await invalidatePublicCaches({ lobby: true });
  return signGroupCover(mapGroup(createdRow), createdRow.cover_storage_path);
}

export async function getRoomHub(
  ctx: SupabaseRepoContext,
  groupId: string,
): Promise<RoomHubPayload> {
  const { supabase, groupRow, group: rawGroup, userId, role, isMember } =
    await ctx.getReadableGroupContext(groupId);
  const today = getVietnamDateString();

  if (!isMember) {
    const [group, { data: statsData }] = await Promise.all([
      signGroupCover(rawGroup, groupRow.cover_storage_path),
      ctx.callPublicRpc("rpc_lobby_room_stats", { p_group_ids: [groupId] }),
    ]);

    const memberCount =
      Array.isArray(statsData) && statsData[0]
        ? Number((statsData[0] as { member_count?: number | string }).member_count ?? 1)
        : 1;

    return {
      vietnamDate: today,
      group: maskGroupLocationForNonMember(group),
      myRole: null,
      isMember: false,
      isOwner: false,
      isAuthenticated: Boolean(userId),
      viewerId: userId ?? null,
      isExpired: isRoomExpired(group.expiresAt),
      memberCount,
      activeInviteToken: null,
      photos: [],
      comments: [],
      photosNextCursor: null,
      photosHasMore: false,
      totalPhotoCount: 0,
      commentsNextCursor: null,
      commentsHasMore: false,
      totalCommentCount: 0,
    };
  }

  const PHOTO_PAGE_LIMIT = 12;
  const COMMENT_PAGE_LIMIT = 20;
  const isOwner = role === "owner";

  const [
    group,
    { count: memberCount },
    { data: photosData },
    { count: totalPhotoCount },
    { data: commentsData, error: commentsErr },
    { count: totalCommentCount },
    inviteRes,
  ] = await Promise.all([
    signGroupCover(rawGroup, groupRow.cover_storage_path),
    supabase
      .from("group_members")
      .select("user_id", { count: "exact", head: true })
      .eq("group_id", groupId),
    queryLunchPhotosWithMediaFallback<DbPhotoWithLikesRow>(async (cols) => {
      const res = await supabase
        .from("lunch_photos")
        .select(cols)
        .eq("group_id", groupId)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(PHOTO_PAGE_LIMIT + 1);
      return {
        data: res.data as unknown as DbPhotoWithLikesRow[] | null,
        error: res.error,
      };
    }, ", photo_likes(user_id)"),
    supabase
      .from("lunch_photos")
      .select("id", { count: "exact", head: true })
      .eq("group_id", groupId)
      .is("deleted_at", null),
    supabase
      .from("room_comments")
      .select(ROOM_COMMENT_SELECT_COLUMNS)
      .eq("group_id", groupId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(COMMENT_PAGE_LIMIT + 1),
    supabase
      .from("room_comments")
      .select("id", { count: "exact", head: true })
      .eq("group_id", groupId)
      .is("deleted_at", null),
    isOwner
      ? supabase
          .from("group_invites")
          .select("token")
          .eq("group_id", groupId)
          .is("revoked_at", null)
          .gt("expires_at", new Date().toISOString())
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const rawPhotoRows = (photosData ?? []) as DbPhotoWithLikesRow[];
  const photosHasMore = rawPhotoRows.length > PHOTO_PAGE_LIMIT;
  const photoRows = photosHasMore ? rawPhotoRows.slice(0, PHOTO_PAGE_LIMIT) : rawPhotoRows;
  const lastPhotoRow = photoRows[photoRows.length - 1];
  const photosNextCursor =
    photosHasMore && lastPhotoRow
      ? encodeTimeIdCursor(lastPhotoRow.created_at, lastPhotoRow.id)
      : null;

  const rawCommentDesc = !commentsErr && commentsData ? (commentsData as DbCommentRow[]) : [];
  const commentsHasMore = rawCommentDesc.length > COMMENT_PAGE_LIMIT;
  const commentRowsDesc = commentsHasMore
    ? rawCommentDesc.slice(0, COMMENT_PAGE_LIMIT)
    : rawCommentDesc;
  const commentRows = [...commentRowsDesc].reverse();
  const oldestCommentRow = commentRows[0];
  const commentsNextCursor =
    commentsHasMore && oldestCommentRow
      ? encodeTimeIdCursor(oldestCommentRow.created_at, oldestCommentRow.id)
      : null;

  const allUserIds = [
    ...photoRows.map((p) => p.uploaded_by),
    ...commentRows.map((c) => c.user_id),
  ];

  const allProfiles = await ctx.fetchProfileMetaMap(allUserIds, userId);

  const photos = await signR2Photos(
    supabase,
    photoRows,
    allProfiles,
    userId,
    isOwner,
    extractEmbeddedPhotoLikes(photoRows),
  );

  const comments: RoomComment[] = commentRows.map((c) => {
    const meta = allProfiles.get(c.user_id);
    return {
      id: c.id,
      groupId: c.group_id,
      userId: c.user_id,
      authorName: meta?.name || "Thành viên",
      authorAvatarUrl: meta?.avatarUrl ?? null,
      content: c.content,
      createdAt: c.created_at,
      canDelete: Boolean(userId && (isOwner || c.user_id === userId)),
    };
  });

  const activeInviteToken = isOwner
    ? ((inviteRes.data as { token?: string } | null)?.token ?? null)
    : null;

  return {
    vietnamDate: today,
    group,
    myRole: role,
    isMember: true,
    isOwner,
    isAuthenticated: Boolean(userId),
    viewerId: userId ?? null,
    isExpired: isRoomExpired(group.expiresAt),
    memberCount: memberCount ?? 1,
    activeInviteToken,
    photos,
    comments,
    photosNextCursor,
    photosHasMore,
    totalPhotoCount: totalPhotoCount ?? photos.length,
    commentsNextCursor,
    commentsHasMore,
    totalCommentCount: totalCommentCount ?? comments.length,
  };
}

export async function getGroupOverview(
  ctx: SupabaseRepoContext,
  groupId: string,
): Promise<GroupOverviewPayload> {
  const { supabase, groupRow, group: rawGroup, userId, role, isMember } =
    await ctx.getReadableGroupContext(groupId);
  const isOwner = role === "owner";

  const [group, { data: membersData }, { data: statsData }, { data: invitesData }] =
    await Promise.all([
      signGroupCover(rawGroup, groupRow.cover_storage_path),
      isMember
        ? supabase
            .from("group_members")
            .select(GROUP_MEMBER_SELECT_COLUMNS)
            .eq("group_id", groupId)
        : Promise.resolve({ data: [] }),
      !isMember
        ? ctx.callPublicRpc("rpc_lobby_room_stats", { p_group_ids: [groupId] })
        : Promise.resolve({ data: null }),
      isOwner
        ? supabase
            .from("group_invites")
            .select(GROUP_INVITE_SELECT_COLUMNS)
            .eq("group_id", groupId)
            .is("revoked_at", null)
            .gt("expires_at", new Date().toISOString())
            .order("created_at", { ascending: false })
            .limit(1)
        : Promise.resolve({ data: [] }),
    ]);

  const nonMemberCount =
    Array.isArray(statsData) && statsData[0]
      ? Number((statsData[0] as { member_count?: number | string }).member_count ?? 1)
      : 1;

  const memberUserIds = (membersData ?? []).map((m) => m.user_id as string);
  const profileMap = await ctx.fetchProfileMetaMap(memberUserIds, userId);

  const members: GroupMember[] = (membersData ?? []).map((m) => {
    const meta = profileMap.get(m.user_id);
    return {
      id: m.id,
      groupId: m.group_id,
      userId: m.user_id,
      role: m.role as GroupRole,
      displayName: meta?.name || "Thành viên",
      avatarUrl: meta?.avatarUrl ?? null,
      joinedAt: m.joined_at,
    };
  });

  const activeInv = isOwner ? invitesData?.[0] : undefined;
  const activeInvite: GroupInvite | null = activeInv
    ? {
        id: activeInv.id,
        groupId: activeInv.group_id,
        token: activeInv.token,
        createdBy: activeInv.created_by,
        expiresAt: activeInv.expires_at,
        revokedAt: activeInv.revoked_at,
        createdAt: activeInv.created_at,
      }
    : null;

  return {
    group: isMember ? group : maskGroupLocationForNonMember(group),
    myRole: role,
    isMember,
    memberCount: isMember ? members.length : nonMemberCount,
    members,
    activeInvite,
  };
}

export async function updateGroup(
  ctx: SupabaseRepoContext,
  groupId: string,
  input: UpdateGroupInput,
): Promise<Group> {
  const { supabase, role } = await ctx.requireMemberRole(groupId);
  if (role !== "owner") {
    throw new AppError("FORBIDDEN_OWNER_ONLY", "Chỉ chủ phòng mới được cập nhật cài đặt phòng.", 403);
  }

  const { data: currentRow, error: currentErr } = await supabase
    .from("groups")
    .select("visibility, has_password")
    .eq("id", groupId)
    .is("deleted_at", null)
    .maybeSingle();

  if (currentErr) throw mapRpcError(currentErr);
  if (!currentRow) {
    throw new AppError("GROUP_NOT_FOUND", "Không tìm thấy phòng này.", 404);
  }

  const currentVisibility = (currentRow.visibility ?? "public") as "public" | "private";
  const currentHasPassword = Boolean(currentRow.has_password);
  const nextVisibility = input.visibility ?? currentVisibility;

  let newPasswordHash: string | null = null;
  if (input.roomPassword !== undefined && input.roomPassword !== null) {
    const trimmed = input.roomPassword.trim();
    if (trimmed.length < ROOM_PASSWORD_MIN_LENGTH || trimmed.length > ROOM_PASSWORD_MAX_LENGTH) {
      throw new AppError(
        "ROOM_PASSWORD_REQUIRED",
        `Mật khẩu phòng cần từ ${ROOM_PASSWORD_MIN_LENGTH} đến ${ROOM_PASSWORD_MAX_LENGTH} ký tự.`,
        400,
      );
    }
    newPasswordHash = await hashRoomPassword(trimmed);
  }

  if (nextVisibility === "private" && !currentHasPassword && !newPasswordHash) {
    throw new AppError(
      "ROOM_PASSWORD_REQUIRED",
      `Vui lòng đặt mật khẩu (${ROOM_PASSWORD_MIN_LENGTH}–${ROOM_PASSWORD_MAX_LENGTH} ký tự) khi chuyển sang phòng riêng tư.`,
      400,
    );
  }

  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (input.name !== undefined) patch.name = input.name.trim();
  if (input.visibility !== undefined) patch.visibility = input.visibility;
  if (input.meetingLat !== undefined) patch.meeting_lat = input.meetingLat;
  if (input.meetingLng !== undefined) patch.meeting_lng = input.meetingLng;
  if (input.meetingLabel !== undefined) patch.meeting_label = input.meetingLabel?.trim() || null;

  if (nextVisibility === "public" && currentHasPassword) {
    await ctx.getAdminClient().from("group_secrets").delete().eq("group_id", groupId);
    patch.has_password = false;
  } else if (newPasswordHash) {
    const { error: pwErr } = await ctx.callAuthenticatedRpc("rpc_set_group_password", {
      p_group_id: groupId,
      p_password_hash: newPasswordHash,
    });
    if (pwErr) throw mapRpcError(pwErr);
    patch.has_password = true;
  }

  const { data, error } = await supabase
    .from("groups")
    .update(patch)
    .eq("id", groupId)
    .is("deleted_at", null)
    .select(GROUP_SELECT_COLUMNS)
    .single();
  if (error) throw mapRpcError(error);
  const visibilityChanged = nextVisibility !== currentVisibility;
  const shouldInvalidateFeed =
    visibilityChanged || (nextVisibility === "public" && input.name !== undefined);
  await Promise.all([
    invalidatePublicCaches({ lobby: true, feed: shouldInvalidateFeed }),
    broadcastRoomSyncEvent(groupId, { kind: "room_updated" }),
  ]);
  const updatedRow = data as DbGroupRow;
  return signGroupCover(mapGroup(updatedRow), updatedRow.cover_storage_path);
}

export async function createOrRotateInvite(
  ctx: SupabaseRepoContext,
  groupId: string,
): Promise<GroupInvite> {
  const { supabase, userId, role } = await ctx.requireMemberRole(groupId);
  if (role !== "owner") {
    throw new AppError("FORBIDDEN_OWNER_ONLY", "Chỉ chủ phòng mới được tạo link mời.", 403);
  }

  const token = crypto.randomBytes(16).toString("hex");
  const ttlSeconds = Math.floor(INVITE_TTL_MS / 1000);
  const admin = ctx.getAdminClient();
  const rpcRes = await admin.rpc("rpc_rotate_group_invite", {
    p_group_id: groupId,
    p_actor_user_id: userId,
    p_token: token,
    p_ttl_seconds: ttlSeconds,
    p_require_owner: true,
  });

  if (rpcRes.error) {
    const isMissingRpc =
      rpcRes.error.code === "42883" ||
      rpcRes.error.code === "PGRST202" ||
      /could not find the function|does not exist/i.test(rpcRes.error.message ?? "");
    if (!isMissingRpc) {
      if (rpcRes.error.message?.includes("GROUP_DELETED")) {
        throw new AppError("GROUP_NOT_FOUND", "Phòng này đã bị xóa.", 404);
      }
      throw mapRpcError(rpcRes.error);
    }

    // Fallback trước khi chạy 0022: kiểm tra phòng chưa xóa và bắt buộc kiểm tra lỗi revoke
    const { data: grpRow, error: grpErr } = await supabase
      .from("groups")
      .select("id")
      .eq("id", groupId)
      .is("deleted_at", null)
      .maybeSingle();
    if (grpErr) throw mapRpcError(grpErr);
    if (!grpRow) throw new AppError("GROUP_NOT_FOUND", "Không tìm thấy phòng này.", 404);

    const { error: revokeErr } = await supabase
      .from("group_invites")
      .update({ revoked_at: new Date().toISOString() })
      .eq("group_id", groupId)
      .is("revoked_at", null);
    if (revokeErr) throw mapRpcError(revokeErr);

    const { data, error } = await supabase
      .from("group_invites")
      .insert({
        group_id: groupId,
        token,
        created_by: userId,
        expires_at: new Date(Date.now() + INVITE_TTL_MS).toISOString(),
      })
      .select(GROUP_INVITE_SELECT_COLUMNS)
      .single();
    if (error) throw mapRpcError(error);

    await broadcastRoomSyncEvent(groupId, { kind: "room_updated" });
    return {
      id: data.id,
      groupId: data.group_id,
      token: data.token,
      createdBy: data.created_by,
      expiresAt: data.expires_at,
      revokedAt: data.revoked_at,
      createdAt: data.created_at,
    };
  }

  const row = (Array.isArray(rpcRes.data) ? rpcRes.data[0] : rpcRes.data) as {
    id: string;
    group_id: string;
    token: string;
    created_by: string;
    expires_at: string;
    revoked_at: string | null;
    created_at: string;
  } | null;

  if (!row) {
    throw new AppError("INVITE_CREATE_FAILED", "Không thể tạo link mời mới.", 500);
  }

  await broadcastRoomSyncEvent(groupId, { kind: "room_updated" });
  return {
    id: row.id,
    groupId: row.group_id,
    token: row.token,
    createdBy: row.created_by,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
    createdAt: row.created_at,
  };
}

export async function revokeActiveInvite(ctx: SupabaseRepoContext, groupId: string): Promise<void> {
  const { supabase, role } = await ctx.requireMemberRole(groupId);
  if (role !== "owner") {
    throw new AppError("FORBIDDEN_OWNER_ONLY", "Chỉ chủ phòng mới được thu hồi link mời.", 403);
  }
  const { error } = await supabase
    .from("group_invites")
    .update({ revoked_at: new Date().toISOString() })
    .eq("group_id", groupId)
    .is("revoked_at", null);
  if (error) throw mapRpcError(error);
  await broadcastRoomSyncEvent(groupId, { kind: "room_updated" });
}

export async function removeMember(
  ctx: SupabaseRepoContext,
  groupId: string,
  targetUserId: string,
): Promise<void> {
  const { supabase, userId, role } = await ctx.requireMemberRole(groupId);
  const isSelf = targetUserId === userId;
  if (isSelf && role === "owner") {
    throw new AppError(
      "CANNOT_REMOVE_SELF",
      "Chủ phòng không thể rời phòng. Bạn có thể xóa phòng nếu muốn kết thúc.",
      400,
    );
  }
  if (!isSelf && role !== "owner") {
    throw new AppError("FORBIDDEN_OWNER_ONLY", "Chỉ chủ phòng mới được gỡ thành viên khác.", 403);
  }
  const { error } = await supabase
    .from("group_members")
    .delete()
    .eq("group_id", groupId)
    .eq("user_id", targetUserId);
  if (error) throw mapRpcError(error);
  await Promise.all([
    invalidatePublicCaches({ lobby: true }),
    invalidateUserFeedCache(targetUserId),
    broadcastRoomSyncEvent(groupId, { kind: "member_removed", userId: targetUserId }),
  ]);
}

export async function deleteGroup(
  ctx: SupabaseRepoContext,
  groupId: string,
): Promise<void> {
  const { userId, role } = await ctx.requireMemberRole(groupId);
  if (role !== "owner") {
    throw new AppError("FORBIDDEN_OWNER_ONLY", "Chỉ chủ phòng mới được xóa phòng.", 403);
  }

  const nowIso = new Date().toISOString();
  const admin = ctx.getAdminClient();
  const { data: updated, error } = await admin
    .from("groups")
    .update({
      deleted_at: nowIso,
      deleted_by: userId,
      updated_at: nowIso,
    })
    .eq("id", groupId)
    .is("deleted_at", null)
    .select("id, visibility")
    .maybeSingle();

  if (error) throw mapRpcError(error);
  if (!updated) {
    throw new AppError("GROUP_NOT_FOUND", "Không tìm thấy phòng này.", 404);
  }

  const isPublic = (updated as { visibility?: string }).visibility !== "private";
  await Promise.all([
    invalidatePublicCaches({ lobby: true, feed: isPublic }),
    broadcastRoomSyncEvent(groupId, { kind: "room_deleted" }),
  ]);
}

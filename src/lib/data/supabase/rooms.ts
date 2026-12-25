import crypto from "node:crypto";
import { sanitizeAndCompressImage } from "../../domain/image-sanitizer";
import {
  buildKeysetCursorFilter,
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
  LobbyRoomCard,
  PaginatedResult,
  PublicPhotoFeedItem,
  RoomComment,
  RoomHubPayload,
} from "../../domain/types";
import { getSupabaseServiceRoleKey, isSupabaseConfigured } from "../../env";
import {
  type CachedLobbyBasePayload,
  type CachedLobbyStats,
  getCachedLobbyPage1,
  getCachedUserPhotoFeedPage1,
  getLobbyPage1RemainingTtl,
  invalidatePublicCaches,
  setCachedLobbyPage1,
  setCachedUserPhotoFeedPage1,
} from "../../redis/app-cache";
import {
  hashRoomPassword,
  ROOM_PASSWORD_MAX_LENGTH,
  ROOM_PASSWORD_MIN_LENGTH,
  verifyRoomPassword,
} from "../../security/room-password";
import { runInBackground } from "../../server/background";
import {
  buildCoverObjectKey,
  deleteObjectFromR2,
  uploadBufferToR2,
} from "../../storage/r2";
import {
  AppError,
  type CreateGroupInput,
  type CursorPageOptions,
  type ListLobbyRoomsOptions,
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
  signR2Photos,
} from "./social-photos";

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
  const { data, error } = await ctx.callAuthenticatedRpc("rpc_join_group_by_invite", {
    p_token: token,
  });
  if (error) throw mapRpcError(error);
  await invalidatePublicCaches({ lobby: true, feed: true });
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
    await invalidatePublicCaches({ lobby: true, feed: true });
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

  await invalidatePublicCaches({ lobby: true, feed: true });
  return { groupId };
}

async function hydrateLobbyBaseFromGroups(
  ctx: SupabaseRepoContext,
  rawRows: DbGroupRow[],
): Promise<CachedLobbyBasePayload> {
  if (rawRows.length === 0) {
    return { groups: [], creators: [], stats: [] };
  }

  const groupIds = rawRows.map((row) => row.id);
  const creatorIds = rawRows.map((row) => row.created_by);

  const [groups, profileMap, { data: statsData, error: statsErr }] = await Promise.all([
    Promise.all(rawRows.map((row) => signGroupCover(mapGroup(row), row.cover_storage_path))),
    ctx.fetchProfileMetaMap(creatorIds, null),
    ctx.callPublicRpc("rpc_lobby_room_stats", { p_group_ids: groupIds }),
  ]);

  const stats: Array<[string, CachedLobbyStats]> = [];

  if (!statsErr && Array.isArray(statsData)) {
    for (const row of statsData as Array<{
      group_id: string;
      member_count: number | string;
      photo_count: number | string;
      like_count: number | string;
      comment_count: number | string;
    }>) {
      stats.push([
        row.group_id,
        {
          memberCount: Number(row.member_count ?? 0),
          photoCount: Number(row.photo_count ?? 0),
          likeCount: Number(row.like_count ?? 0),
          commentCount: Number(row.comment_count ?? 0),
        },
      ]);
    }
  }

  return {
    groups,
    creators: Array.from(profileMap.entries()),
    stats,
  };
}

type LobbyMembershipRow = {
  group_id: string;
  role: string;
  groups?:
    | {
        meeting_lat: number | null;
        meeting_lng: number | null;
        meeting_label: string | null;
      }
    | Array<{
        meeting_lat: number | null;
        meeting_lng: number | null;
        meeting_label: string | null;
      }>
    | null;
};

async function fetchUserMembershipsForGroups(
  supabase: Awaited<ReturnType<SupabaseRepoContext["getServerClient"]>>,
  userId: string | null,
  groupIds: string[],
): Promise<LobbyMembershipRow[]> {
  if (!userId || groupIds.length === 0) return [];
  const { data } = await supabase
    .from("group_members")
    .select("group_id, role, groups(meeting_lat, meeting_lng, meeting_label)")
    .eq("user_id", userId)
    .in("group_id", groupIds);
  return (data ?? []) as unknown as LobbyMembershipRow[];
}

async function assembleLobbyCards(
  supabase: Awaited<ReturnType<SupabaseRepoContext["getServerClient"]>>,
  userId: string | null,
  base: CachedLobbyBasePayload,
  preloadedMemberships?: LobbyMembershipRow[],
): Promise<LobbyRoomCard[]> {
  if (base.groups.length === 0) return [];

  const groupIds = base.groups.map((group) => group.id);
  const myMemberships =
    preloadedMemberships ?? (await fetchUserMembershipsForGroups(supabase, userId, groupIds));

  const myRoleByGroup = new Map<string, GroupRole>();
  const myLocByGroup = new Map<
    string,
    { meeting_lat: number | null; meeting_lng: number | null; meeting_label: string | null }
  >();
  for (const m of myMemberships ?? []) {
    myRoleByGroup.set(m.group_id, m.role as GroupRole);
    const loc = Array.isArray(m.groups) ? m.groups[0] : m.groups;
    if (loc) {
      myLocByGroup.set(m.group_id, loc);
    }
  }

  const profileMap = new Map(base.creators);
  const statsMap = new Map(base.stats);

  return base.groups.map((group) => {
    const myRole = myRoleByGroup.get(group.id) ?? null;
    const isMember = myRole !== null;
    const expired = isRoomExpired(group.expiresAt);
    const creatorMeta = profileMap.get(group.createdBy);
    const stats = statsMap.get(group.id);

    let safeGroup: Group;
    if (isMember) {
      const memberLoc = myLocByGroup.get(group.id);
      safeGroup =
        memberLoc && (group.meetingLat == null || group.meetingLabel == null)
          ? {
              ...group,
              meetingLat: memberLoc.meeting_lat ?? group.meetingLat,
              meetingLng: memberLoc.meeting_lng ?? group.meetingLng,
              meetingLabel: memberLoc.meeting_label ?? group.meetingLabel,
            }
          : group;
    } else {
      safeGroup = maskGroupLocationForNonMember(group);
    }

    return {
      group: safeGroup,
      creatorName: creatorMeta?.name || "Thành viên",
      creatorAvatarUrl: creatorMeta?.avatarUrl ?? null,
      memberCount: stats?.memberCount ?? 1,
      isMember,
      myRole,
      isExpired: expired,
      photoCount: stats?.photoCount ?? 0,
      likeCount: stats?.likeCount ?? 0,
      commentCount: stats?.commentCount ?? 0,
    };
  });
}

async function fetchLobbyGroupRows(
  ctx: SupabaseRepoContext,
  params: {
    visibility: "all" | "public" | "private";
    q: string;
    cursor: { ts: string; id: string } | null;
    limit: number;
  },
) {
  const { data, error } = await ctx.callViewerRpc(
    "rpc_list_lobby_groups",
    {
      p_show_expired: false,
      p_visibility: params.visibility !== "all" ? params.visibility : null,
      p_query: params.q || null,
      p_cursor_ts: params.cursor?.ts ?? null,
      p_cursor_id: params.cursor?.id ?? null,
      p_limit: params.limit + 1,
    },
    null,
  );

  return { data: error ? null : ((data ?? []) as DbGroupRow[]), error };
}

export async function listLobbyRoomsPage(
  ctx: SupabaseRepoContext,
  options: ListLobbyRoomsOptions = {},
): Promise<PaginatedResult<LobbyRoomCard>> {
  if (!isSupabaseConfigured()) return { items: [], nextCursor: null, hasMore: false };

  const limit = clampPageLimit(options.limit, 8, 24);
  const cursor = decodeTimeIdCursor(options.cursor);
  const q = sanitizeSearchToken(options.q || "");
  const visibility: "all" | "public" | "private" =
    options.visibility && options.visibility !== "all" ? options.visibility : "all";
  const isDefaultPage1 = !cursor && limit === 8 && !q && visibility === "all";

  const [{ supabase, user }, cachedPage1] = await Promise.all([
    ctx.readAuthContext(),
    isDefaultPage1 ? getCachedLobbyPage1() : Promise.resolve(null),
  ]);

  if (cachedPage1) {
    const activeGroups = cachedPage1.groups.filter((g) => !isRoomExpired(g.expiresAt));
    const items = await assembleLobbyCards(supabase, user?.id ?? null, {
      ...cachedPage1,
      groups: activeGroups,
    });
    return {
      items,
      nextCursor: cachedPage1.nextCursor,
      hasMore: cachedPage1.hasMore,
    };
  }

  const { data: groupsData, error } = await fetchLobbyGroupRows(ctx, {
    visibility,
    q,
    cursor,
    limit,
  });

  if (error) throw mapRpcError(error);

  const allFetchedRows = (groupsData ?? []).filter((row) =>
    row.expires_at ? !isRoomExpired(row.expires_at) : true,
  );
  const hasMore = allFetchedRows.length > limit;
  const pageRows = hasMore ? allFetchedRows.slice(0, limit) : allFetchedRows;
  const lastRow = pageRows[pageRows.length - 1];
  const nextCursor =
    hasMore && lastRow ? encodeTimeIdCursor(lastRow.created_at, lastRow.id) : null;

  const pageGroupIds = pageRows.map((g) => g.id);
  const [base, memberships] = await Promise.all([
    hydrateLobbyBaseFromGroups(ctx, pageRows),
    fetchUserMembershipsForGroups(supabase, user?.id ?? null, pageGroupIds),
  ]);
  if (isDefaultPage1) {
    runInBackground(() => setCachedLobbyPage1({ ...base, nextCursor, hasMore }));
  }

  const items = await assembleLobbyCards(supabase, user?.id ?? null, base, memberships);
  return { items, nextCursor, hasMore };
}

export async function warmLobbyPage1CacheIfStale(ctx: SupabaseRepoContext): Promise<void> {
  if (!isSupabaseConfigured()) return;
  const remainingTtl = await getLobbyPage1RemainingTtl();
  if (remainingTtl === null || remainingTtl > 90) return;

  const limit = 8;
  const { data: groupsData, error } = await fetchLobbyGroupRows(ctx, {
    visibility: "all",
    q: "",
    cursor: null,
    limit,
  });

  if (error) return;

  const allFetchedRows = (groupsData ?? []).filter((row) =>
    row.expires_at ? !isRoomExpired(row.expires_at) : true,
  );
  const hasMore = allFetchedRows.length > limit;
  const pageRows = hasMore ? allFetchedRows.slice(0, limit) : allFetchedRows;
  const lastRow = pageRows[pageRows.length - 1];
  const nextCursor =
    hasMore && lastRow ? encodeTimeIdCursor(lastRow.created_at, lastRow.id) : null;

  const base = await hydrateLobbyBaseFromGroups(ctx, pageRows);
  await setCachedLobbyPage1({ ...base, nextCursor, hasMore });
}

async function hydrateFeedItemsForRows(
  ctx: SupabaseRepoContext,
  supabase: Awaited<ReturnType<typeof ctx.getServerClient>>,
  rows: DbPhotoWithLikesRow[],
  groupMap: Map<string, { id: string; name: string }>,
  userId: string,
): Promise<PublicPhotoFeedItem[]> {
  if (rows.length === 0) return [];
  const uploaderIds = rows.map((r) => r.uploaded_by);
  const profileMap = await ctx.fetchProfileMetaMap(uploaderIds, userId);
  const signed = await signR2Photos(
    supabase,
    rows,
    profileMap,
    userId,
    false,
    extractEmbeddedPhotoLikes(rows),
  );
  return signed.map((photo) => {
    const grp = groupMap.get(photo.groupId)!;
    return {
      photo,
      groupId: grp.id,
      groupName: grp.name,
      createdDate: getVietnamDateString(new Date(photo.createdAt)),
    };
  });
}

async function fetchViewerJoinedPublicGroups(
  supabase: Awaited<ReturnType<SupabaseRepoContext["getServerClient"]>>,
  userId: string,
): Promise<Array<{ id: string; name: string }>> {
  const { data: joinedData, error } = await supabase
    .from("group_members")
    .select("group_id, groups!inner(id, name, visibility, deleted_at)")
    .eq("user_id", userId)
    .eq("groups.visibility", "public")
    .is("groups.deleted_at", null);

  if (error || !joinedData) return [];

  const seen = new Set<string>();
  const result: Array<{ id: string; name: string }> = [];
  for (const row of joinedData as unknown as Array<{
    group_id: string;
    groups:
      | { id: string; name: string }
      | Array<{ id: string; name: string }>
      | null;
  }>) {
    const grp = Array.isArray(row.groups) ? row.groups[0] : row.groups;
    if (grp && grp.id && !seen.has(grp.id)) {
      seen.add(grp.id);
      result.push({
        id: grp.id,
        name: grp.name,
      });
    }
  }
  return result;
}

export async function listPublicPhotoFeedPage(
  ctx: SupabaseRepoContext,
  options: CursorPageOptions = {},
): Promise<PaginatedResult<PublicPhotoFeedItem>> {
  if (!isSupabaseConfigured()) return { items: [], nextCursor: null, hasMore: false };
  const { supabase, user } = await ctx.readAuthContext();
  if (!user) return { items: [], nextCursor: null, hasMore: false };

  const limit = clampPageLimit(options.limit, 12, 30);
  const cursor = decodeTimeIdCursor(options.cursor);
  const isDefaultPage1 = !cursor && limit === 12;

  if (isDefaultPage1) {
    const cachedPage = await getCachedUserPhotoFeedPage1(user.id);
    if (cachedPage) return cachedPage;
  }

  const groups = await fetchViewerJoinedPublicGroups(supabase, user.id);
  if (groups.length === 0) {
    const emptyPage = { items: [], nextCursor: null, hasMore: false };
    if (isDefaultPage1) runInBackground(() => setCachedUserPhotoFeedPage1(user.id, emptyPage));
    return emptyPage;
  }

  const groupMap = new Map(groups.map((g) => [g.id, g]));
  let query = supabase
    .from("lunch_photos")
    .select("*, photo_likes(user_id)")
    .is("deleted_at", null)
    .in(
      "group_id",
      groups.map((g) => g.id),
    );

  if (cursor) {
    query = query.or(buildKeysetCursorFilter(cursor));
  }

  const { data: photosData, error } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit + 1);

  if (error) throw mapRpcError(error);

  const rawRows = (photosData ?? []) as DbPhotoWithLikesRow[];
  const hasMore = rawRows.length > limit;
  const pageRows = hasMore ? rawRows.slice(0, limit) : rawRows;
  const lastRow = pageRows[pageRows.length - 1];
  const nextCursor =
    hasMore && lastRow ? encodeTimeIdCursor(lastRow.created_at, lastRow.id) : null;

  const items = await hydrateFeedItemsForRows(ctx, supabase, pageRows, groupMap, user.id);
  const page: PaginatedResult<PublicPhotoFeedItem> = { items, nextCursor, hasMore };

  if (isDefaultPage1) {
    runInBackground(() => setCachedUserPhotoFeedPage1(user.id, page));
  }
  return page;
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
  options: CursorPageOptions = {},
): Promise<PaginatedResult<GroupSummary>> {
  const { supabase, user } = await ctx.requireUser();
  const limit = clampPageLimit(options.limit, 12, 30);
  const cursor = decodeTimeIdCursor(options.cursor);

  let query = supabase
    .from("group_members")
    .select(
      "id, joined_at, role, groups!inner(*, member_totals:group_members(count))",
    )
    .eq("user_id", user.id)
    .is("groups.deleted_at", null);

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

  type RoomWithSummary = DbGroupRow & {
    member_totals: { count: number }[];
  };
  type MembershipPageRow = {
    id: string;
    joined_at: string;
    role: string;
    groups: unknown;
  };

  const rows = (memberships ?? []) as MembershipPageRow[];
  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const lastRow = pageRows[pageRows.length - 1];
  const nextCursor =
    hasMore && lastRow ? encodeTimeIdCursor(lastRow.joined_at, lastRow.id) : null;

  const items: GroupSummary[] = [];
  for (const membership of pageRows) {
    const room = membership.groups as RoomWithSummary | null;
    if (!room) continue;
    items.push({
      group: mapGroup(room),
      role: membership.role as GroupRole,
      memberCount: room.member_totals[0]?.count ?? 1,
    });
  }

  return { items, nextCursor, hasMore };
}

export async function createGroup(
  ctx: SupabaseRepoContext,
  input: CreateGroupInput,
): Promise<Group> {
  if (
    typeof input.meetingLat !== "number" ||
    !Number.isFinite(input.meetingLat) ||
    typeof input.meetingLng !== "number" ||
    !Number.isFinite(input.meetingLng)
  ) {
    throw new AppError(
      "LOCATION_REQUIRED",
      "Vui lòng bật GPS hoặc chọn vị trí trước khi tạo phòng.",
      400,
    );
  }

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
      p_meeting_lat: input.meetingLat,
      p_meeting_lng: input.meetingLng,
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
    supabase
      .from("lunch_photos")
      .select("*, photo_likes(user_id)")
      .eq("group_id", groupId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(PHOTO_PAGE_LIMIT + 1),
    supabase
      .from("lunch_photos")
      .select("id", { count: "exact", head: true })
      .eq("group_id", groupId)
      .is("deleted_at", null),
    supabase
      .from("room_comments")
      .select("*")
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
        ? supabase.from("group_members").select("*").eq("group_id", groupId)
        : Promise.resolve({ data: [] }),
      !isMember
        ? ctx.callPublicRpc("rpc_lobby_room_stats", { p_group_ids: [groupId] })
        : Promise.resolve({ data: null }),
      isOwner
        ? supabase
            .from("group_invites")
            .select("*")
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
    .select("*")
    .single();
  if (error) throw mapRpcError(error);
  await invalidatePublicCaches({ lobby: true, feed: true });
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
  await supabase
    .from("group_invites")
    .update({ revoked_at: new Date().toISOString() })
    .eq("group_id", groupId)
    .is("revoked_at", null);

  const { data, error } = await supabase
    .from("group_invites")
    .insert({
      group_id: groupId,
      token: crypto.randomBytes(16).toString("hex"),
      created_by: userId,
      expires_at: new Date(Date.now() + INVITE_TTL_MS).toISOString(),
    })
    .select("*")
    .single();
  if (error) throw mapRpcError(error);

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
  await invalidatePublicCaches({ lobby: true, feed: true });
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
    .select("id")
    .maybeSingle();

  if (error) throw mapRpcError(error);
  if (!updated) {
    throw new AppError("GROUP_NOT_FOUND", "Không tìm thấy phòng này.", 404);
  }

  await invalidatePublicCaches({ lobby: true, feed: true });
}

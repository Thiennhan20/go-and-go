import crypto from "node:crypto";
import { sanitizeAndCompressImage } from "../../domain/image-sanitizer";
import {
  clampPageLimit,
  decodeTimeIdCursor,
  encodeTimeIdCursor,
  sanitizeSearchToken,
} from "../../domain/pagination";
import { isRoomExpired } from "../../domain/session-types";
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
  PollHistoryItem,
  PublicPhotoFeedItem,
  SessionType,
} from "../../domain/types";
import { isSupabaseConfigured } from "../../env";
import {
  type CachedLobbyBasePayload,
  type CachedLobbyPollSummary,
  type CachedLobbyStats,
  getCachedLobbyBase,
  getCachedLobbyPage1,
  getCachedUserPhotoFeed,
  getCachedUserPhotoFeedPage1,
  getLobbyPage1RemainingTtl,
  invalidatePublicCaches,
  setCachedLobbyBase,
  setCachedLobbyPage1,
  setCachedUserPhotoFeed,
  setCachedUserPhotoFeedPage1,
} from "../../redis/app-cache";
import { runInBackground } from "../../server/background";
import { buildCoverObjectKey, deleteObjectFromR2, uploadBufferToR2 } from "../../storage/r2";
import { createSupabaseServerClient } from "../../supabase/server";
import {
  AppError,
  type CreateGroupInput,
  type CursorPageOptions,
  type ListLobbyRoomsOptions,
  type UpdateGroupInput,
} from "../repository";
import type { SupabaseRepoContext } from "./context";
import {
  type DbGroupRow,
  type DbNominationRow,
  type DbPhotoRow,
  type DbPlaceRow,
  type DbPollRow,
  type DbVisitRow,
  type DbVoteRow,
  mapGroup,
  mapPlace,
  mapPoll,
  mapRpcError,
  mapVisit,
  maskGroupLocationForNonMember,
  signGroupCover,
} from "./mappers";
import { hydratePlaces } from "./places";
import { assembleRankedNominations, buildLastVisitMap } from "./polls";
import {
  type DbPhotoWithLikesRow,
  extractEmbeddedPhotoLikes,
  signR2Photos,
} from "./social-photos";

export async function previewInvite(token: string): Promise<InvitePreview> {
  if (!isSupabaseConfigured()) return { status: "not_found" };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("rpc_preview_invite", { p_token: token });
  if (error) {
    return { status: "not_found" };
  }
  return data as InvitePreview;
}

export async function joinGroupByInvite(
  ctx: SupabaseRepoContext,
  token: string,
): Promise<{ groupId: string }> {
  const { supabase } = await ctx.requireUser();
  const { data, error } = await supabase.rpc("rpc_join_group_by_invite", {
    p_token: token,
  });
  if (error) throw mapRpcError(error);
  await invalidatePublicCaches({ lobby: true, feed: true });
  return { groupId: data as string };
}

export async function joinPublicGroup(
  ctx: SupabaseRepoContext,
  groupId: string,
): Promise<{ groupId: string }> {
  const { supabase } = await ctx.requireUser();
  const { data, error } = await supabase.rpc("rpc_join_public_group", {
    p_group_id: groupId,
  });
  if (error) throw mapRpcError(error);
  await invalidatePublicCaches({ lobby: true, feed: true });
  return { groupId: data as string };
}

async function hydrateLobbyBaseFromGroups(
  ctx: SupabaseRepoContext,
  supabase: Awaited<ReturnType<typeof ctx.getServerClient>>,
  rawGroups: Group[],
): Promise<CachedLobbyBasePayload> {
  if (rawGroups.length === 0) {
    return { groups: [], creators: [], latestPolls: [], stats: [] };
  }

  const groupIds = rawGroups.map((group) => group.id);
  const creatorIds = rawGroups.map((group) => group.createdBy);

  const [groups, profileMap, { data: pollsData }, { data: statsData, error: statsErr }] =
    await Promise.all([
      Promise.all(rawGroups.map((group) => signGroupCover(group))),
      ctx.fetchProfileMetaMap(supabase, creatorIds),
      supabase
        .from("daily_polls")
        .select("group_id, status, expires_at, created_at")
        .in("group_id", groupIds)
        .order("created_at", { ascending: false }),
      supabase.rpc("rpc_lobby_room_stats", { p_group_ids: groupIds }),
    ]);

  const latestPolls: Array<[string, CachedLobbyPollSummary]> = [];
  const seenPollGroups = new Set<string>();
  for (const p of (pollsData ?? []) as Array<
    Pick<DbPollRow, "group_id" | "status" | "expires_at">
  >) {
    if (!seenPollGroups.has(p.group_id)) {
      seenPollGroups.add(p.group_id);
      latestPolls.push([p.group_id, { status: p.status, expiresAt: p.expires_at ?? null }]);
    }
  }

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
    latestPolls,
    stats,
  };
}

async function fetchLobbyBaseData(
  ctx: SupabaseRepoContext,
  supabase: Awaited<ReturnType<typeof ctx.getServerClient>>,
): Promise<CachedLobbyBasePayload> {
  const { data: groupsData, error } = await supabase
    .from("groups")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(30);

  if (error) throw mapRpcError(error);
  const rawGroups = ((groupsData ?? []) as DbGroupRow[]).map((r) => mapGroup(r));
  return hydrateLobbyBaseFromGroups(ctx, supabase, rawGroups);
}

async function fetchUserMembershipsForGroups(
  supabase: Awaited<ReturnType<SupabaseRepoContext["getServerClient"]>>,
  userId: string | null,
  groupIds: string[],
): Promise<Array<{ group_id: string; role: string }>> {
  if (!userId || groupIds.length === 0) return [];
  const { data } = await supabase
    .from("group_members")
    .select("group_id, role")
    .eq("user_id", userId)
    .in("group_id", groupIds);
  return (data ?? []) as Array<{ group_id: string; role: string }>;
}

async function assembleLobbyCards(
  supabase: Awaited<ReturnType<SupabaseRepoContext["getServerClient"]>>,
  userId: string | null,
  base: CachedLobbyBasePayload,
  preloadedMemberships?: Array<{ group_id: string; role: string }>,
): Promise<LobbyRoomCard[]> {
  if (base.groups.length === 0) return [];

  const groupIds = base.groups.map((group) => group.id);
  const myMemberships =
    preloadedMemberships ?? (await fetchUserMembershipsForGroups(supabase, userId, groupIds));

  const myRoleByGroup = new Map<string, GroupRole>();
  for (const m of myMemberships ?? []) {
    myRoleByGroup.set(m.group_id as string, m.role as GroupRole);
  }

  const profileMap = new Map(base.creators);
  const latestPollByGroup = new Map(base.latestPolls);
  const statsMap = new Map(base.stats);

  return base.groups.map((group) => {
    const myRole = myRoleByGroup.get(group.id) ?? null;
    const isMember = myRole !== null;
    const expired = isRoomExpired(group.expiresAt);
    const creatorMeta = profileMap.get(group.createdBy);
    const stats = statsMap.get(group.id);
    const safeGroup = isMember ? group : maskGroupLocationForNonMember(group);

    if (group.visibility === "private" && !isMember) {
      return {
        group: safeGroup,
        creatorName: creatorMeta?.name || "Thành viên",
        creatorAvatarUrl: creatorMeta?.avatarUrl ?? null,
        memberCount: stats?.memberCount ?? 1,
        isMember: false,
        myRole: null,
        isExpired: expired,
        activeStatus: expired ? "expired" : "none",
        nominationCount: 0,
        photoCount: stats?.photoCount ?? 0,
        likeCount: stats?.likeCount ?? 0,
        commentCount: stats?.commentCount ?? 0,
        coverPhoto: null,
        winningPlaceName: null,
      };
    }

    const latestPoll = latestPollByGroup.get(group.id) ?? null;
    const activeStatus = latestPoll
      ? latestPoll.status === "open" &&
        latestPoll.expiresAt &&
        isRoomExpired(latestPoll.expiresAt)
        ? "expired"
        : latestPoll.status
      : "none";

    return {
      group: safeGroup,
      creatorName: creatorMeta?.name || "Thành viên",
      creatorAvatarUrl: creatorMeta?.avatarUrl ?? null,
      memberCount: stats?.memberCount ?? 1,
      isMember,
      myRole,
      isExpired: expired,
      activeStatus,
      nominationCount: 0,
      photoCount: stats?.photoCount ?? 0,
      likeCount: stats?.likeCount ?? 0,
      commentCount: stats?.commentCount ?? 0,
      coverPhoto: null,
      winningPlaceName: null,
    };
  });
}

export async function listLobbyRooms(ctx: SupabaseRepoContext): Promise<LobbyRoomCard[]> {
  if (!isSupabaseConfigured()) return [];
  const [{ supabase, user }, cachedBase] = await Promise.all([
    ctx.readAuthContext(),
    getCachedLobbyBase(),
  ]);

  let base = cachedBase;
  if (!base) {
    base = await fetchLobbyBaseData(ctx, supabase);
    await setCachedLobbyBase(base);
  }

  const cards = await assembleLobbyCards(supabase, user?.id ?? null, base);
  return cards.sort((a, b) => {
    if (a.isExpired !== b.isExpired) return a.isExpired ? 1 : -1;
    return a.group.createdAt < b.group.createdAt ? 1 : -1;
  });
}

export async function listLobbyRoomsPage(
  ctx: SupabaseRepoContext,
  options: ListLobbyRoomsOptions = {},
): Promise<PaginatedResult<LobbyRoomCard>> {
  if (!isSupabaseConfigured()) return { items: [], nextCursor: null, hasMore: false };

  const limit = clampPageLimit(options.limit, 8, 24);
  const cursor = decodeTimeIdCursor(options.cursor);
  const q = sanitizeSearchToken(options.q || "");
  const session = options.session && options.session !== "all" ? options.session : "all";
  const visibility =
    options.visibility && options.visibility !== "all" ? options.visibility : "all";
  const showExpired = Boolean(options.showExpired);
  const isDefaultPage1 =
    !cursor && limit === 8 && !q && session === "all" && visibility === "all" && !showExpired;

  const [{ supabase, user }, cachedPage1] = await Promise.all([
    ctx.readAuthContext(),
    isDefaultPage1 ? getCachedLobbyPage1() : Promise.resolve(null),
  ]);

  if (cachedPage1) {
    const activeGroups = !showExpired
      ? cachedPage1.groups.filter((g) => !isRoomExpired(g.expiresAt))
      : cachedPage1.groups;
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

  let query = supabase.from("groups").select("*");
  if (!showExpired) {
    query = query.gt("expires_at", new Date().toISOString());
  }
  if (session !== "all") {
    query = query.eq("session_type", session);
  }
  if (visibility !== "all") {
    query = query.eq("visibility", visibility);
  }
  if (q) {
    query = query.or(`name.ilike.%${q}%,description.ilike.%${q}%`);
  }
  if (cursor) {
    query = query.or(
      `created_at.lt."${cursor.ts}",and(created_at.eq."${cursor.ts}",id.lt."${cursor.id}")`,
    );
  }

  const { data: groupsData, error } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit + 1);

  if (error) throw mapRpcError(error);

  const allFetched = ((groupsData ?? []) as DbGroupRow[]).map((r) => mapGroup(r));
  const hasMore = allFetched.length > limit;
  const pageGroups = hasMore ? allFetched.slice(0, limit) : allFetched;
  const lastGroup = pageGroups[pageGroups.length - 1];
  const nextCursor =
    hasMore && lastGroup ? encodeTimeIdCursor(lastGroup.createdAt, lastGroup.id) : null;

  const pageGroupIds = pageGroups.map((g) => g.id);
  const [base, memberships] = await Promise.all([
    hydrateLobbyBaseFromGroups(ctx, supabase, pageGroups),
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
  const supabase = await ctx.getServerClient();
  const { data: groupsData, error } = await supabase
    .from("groups")
    .select("*")
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit + 1);

  if (error) return;

  const allFetched = ((groupsData ?? []) as DbGroupRow[]).map((r) => mapGroup(r));
  const hasMore = allFetched.length > limit;
  const pageGroups = hasMore ? allFetched.slice(0, limit) : allFetched;
  const lastGroup = pageGroups[pageGroups.length - 1];
  const nextCursor =
    hasMore && lastGroup ? encodeTimeIdCursor(lastGroup.createdAt, lastGroup.id) : null;

  const base = await hydrateLobbyBaseFromGroups(ctx, supabase, pageGroups);
  await setCachedLobbyPage1({ ...base, nextCursor, hasMore });
}

async function hydrateFeedItemsForRows(
  ctx: SupabaseRepoContext,
  supabase: Awaited<ReturnType<typeof ctx.getServerClient>>,
  rows: DbPhotoWithLikesRow[],
  groupMap: Map<string, { id: string; name: string; session_type: SessionType }>,
  userId: string,
): Promise<PublicPhotoFeedItem[]> {
  if (rows.length === 0) return [];
  const uploaderIds = rows.map((r) => r.uploaded_by);
  const profileMap = await ctx.fetchProfileMetaMap(supabase, uploaderIds);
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
      sessionType: grp.session_type ?? "hangout",
      pollDate: getVietnamDateString(new Date(photo.createdAt)),
    };
  });
}

async function fetchViewerJoinedPublicGroups(
  supabase: Awaited<ReturnType<SupabaseRepoContext["getServerClient"]>>,
  userId: string,
): Promise<Array<{ id: string; name: string; session_type: SessionType }>> {
  const { data: joinedData, error } = await supabase
    .from("group_members")
    .select("group_id, groups!inner(id, name, session_type, visibility)")
    .eq("user_id", userId)
    .eq("groups.visibility", "public");

  if (error || !joinedData) return [];

  const seen = new Set<string>();
  const result: Array<{ id: string; name: string; session_type: SessionType }> = [];
  for (const row of joinedData as unknown as Array<{
    group_id: string;
    groups:
      | { id: string; name: string; session_type: SessionType }
      | Array<{ id: string; name: string; session_type: SessionType }>
      | null;
  }>) {
    const grp = Array.isArray(row.groups) ? row.groups[0] : row.groups;
    if (grp && grp.id && !seen.has(grp.id)) {
      seen.add(grp.id);
      result.push({
        id: grp.id,
        name: grp.name,
        session_type: grp.session_type,
      });
    }
  }
  return result;
}

export async function listPublicPhotoFeed(
  ctx: SupabaseRepoContext,
): Promise<PublicPhotoFeedItem[]> {
  if (!isSupabaseConfigured()) return [];
  const { supabase, user } = await ctx.readAuthContext();
  if (!user) return [];

  const cachedFeed = await getCachedUserPhotoFeed(user.id);
  if (cachedFeed) return cachedFeed;

  const groups = await fetchViewerJoinedPublicGroups(supabase, user.id);
  if (groups.length === 0) {
    await setCachedUserPhotoFeed(user.id, []);
    return [];
  }

  const groupMap = new Map(groups.map((g) => [g.id, g]));
  const { data: photosData } = await supabase
    .from("lunch_photos")
    .select("*")
    .in(
      "group_id",
      groups.map((g) => g.id),
    )
    .order("created_at", { ascending: false })
    .limit(60);

  const rows = (photosData ?? []) as DbPhotoRow[];
  const feedItems = await hydrateFeedItemsForRows(ctx, supabase, rows, groupMap, user.id);

  await setCachedUserPhotoFeed(user.id, feedItems);
  return feedItems;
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
    .in(
      "group_id",
      groups.map((g) => g.id),
    );

  if (cursor) {
    query = query.or(
      `created_at.lt."${cursor.ts}",and(created_at.eq."${cursor.ts}",id.lt."${cursor.id}")`,
    );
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
    .select("groups(id, name, member_totals:group_members(count))")
    .eq("user_id", user.id);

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

export async function listMyGroups(ctx: SupabaseRepoContext): Promise<GroupSummary[]> {
  const { supabase, user } = await ctx.requireUser();
  const { data: memberships, error } = await supabase
    .from("group_members")
    .select(
      "role, groups(*, member_totals:group_members(count), latest_poll:daily_polls(status, expires_at))",
    )
    .eq("user_id", user.id)
    .order("created_at", { referencedTable: "groups.latest_poll", ascending: false })
    .limit(1, { referencedTable: "groups.latest_poll" });

  if (error) throw mapRpcError(error);

  type RoomWithSummary = DbGroupRow & {
    member_totals: { count: number }[];
    latest_poll: Pick<DbPollRow, "status" | "expires_at">[];
  };
  const summaries = await Promise.all(
    (memberships ?? []).map(async (membership): Promise<GroupSummary | null> => {
      const room = membership.groups as unknown as RoomWithSummary | null;
      if (!room) return null;

      const latestPoll = room.latest_poll[0];
      const expired =
        latestPoll?.status === "open" &&
        latestPoll.expires_at &&
        isRoomExpired(latestPoll.expires_at);
      return {
        group: await signGroupCover(mapGroup(room)),
        role: membership.role as GroupRole,
        memberCount: room.member_totals[0]?.count ?? 1,
        todayStatus: expired ? "expired" : latestPoll?.status ?? "none",
      };
    }),
  );
  return summaries.filter((summary) => summary !== null);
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
      "id, joined_at, role, groups(*, member_totals:group_members(count), latest_poll:daily_polls(status, expires_at))",
    )
    .eq("user_id", user.id)
    .order("created_at", { referencedTable: "groups.latest_poll", ascending: false })
    .limit(1, { referencedTable: "groups.latest_poll" });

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
    latest_poll: Pick<DbPollRow, "status" | "expires_at">[];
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
    const latestPoll = room.latest_poll[0];
    const expired =
      latestPoll?.status === "open" &&
      latestPoll.expires_at &&
      isRoomExpired(latestPoll.expires_at);
    items.push({
      // Thẻ Phòng của tôi không hiển thị ảnh bìa, nên bỏ qua ký Presigned URL R2 dư thừa
      group: mapGroup(room),
      role: membership.role as GroupRole,
      memberCount: room.member_totals[0]?.count ?? 1,
      todayStatus: expired ? "expired" : latestPoll?.status ?? "none",
    });
  }

  return { items, nextCursor, hasMore };
}

export async function createGroup(
  ctx: SupabaseRepoContext,
  input: CreateGroupInput,
): Promise<Group> {
  const [{ supabase }, sanitized] = await Promise.all([
    ctx.requireUser(),
    sanitizeAndCompressImage(input.coverBuffer),
  ]);

  const groupId = crypto.randomUUID();
  const coverKey = buildCoverObjectKey(groupId);

  const [rpcOutcome, uploadOutcome] = await Promise.allSettled([
    supabase.rpc("rpc_create_group", {
      p_name: input.name,
      p_meeting_lat: input.meetingLat ?? null,
      p_meeting_lng: input.meetingLng ?? null,
      p_meeting_label: input.meetingLabel ?? null,
      p_visibility: input.visibility ?? "public",
      p_session_type: input.sessionType ?? "hangout",
      p_description: input.description ?? null,
      p_group_id: groupId,
      p_cover_storage_path: coverKey,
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
    await supabase
      .from("groups")
      .update({ cover_storage_path: null })
      .eq("id", createdRow.id)
      .then(undefined, () => {});
    throw uploadOutcome.reason;
  }

  await invalidatePublicCaches({ lobby: true });
  return signGroupCover(mapGroup(createdRow));
}

export async function getGroupOverview(
  ctx: SupabaseRepoContext,
  groupId: string,
): Promise<GroupOverviewPayload> {
  const { supabase, group: rawGroup, userId, role, isMember } =
    await ctx.getReadableGroupContext(groupId);

  const [
    group,
    { data: membersData },
    { data: invitesData },
    { data: pollsData },
    { data: placesData },
    { data: nomsData },
    { data: votesData },
    { data: visitsData },
    { data: photoMetaData },
  ] = await Promise.all([
    signGroupCover(rawGroup),
    supabase.from("group_members").select("*").eq("group_id", groupId),
    isMember
      ? supabase
          .from("group_invites")
          .select("*")
          .eq("group_id", groupId)
          .is("revoked_at", null)
          .gt("expires_at", new Date().toISOString())
          .order("created_at", { ascending: false })
          .limit(1)
      : Promise.resolve({ data: [] }),
    isMember
      ? supabase
          .from("daily_polls")
          .select("*")
          .eq("group_id", groupId)
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [] }),
    isMember
      ? supabase.from("group_places").select("*").eq("group_id", groupId)
      : Promise.resolve({ data: [] }),
    isMember
      ? supabase
          .from("poll_nominations")
          .select("*")
          .eq("group_id", groupId)
          .order("nomination_order", { ascending: true })
      : Promise.resolve({ data: [] }),
    isMember
      ? supabase
          .from("poll_votes")
          .select("nomination_id, poll_id, user_id")
          .eq("group_id", groupId)
      : Promise.resolve({ data: [] }),
    isMember
      ? supabase.from("place_visits").select("*").eq("group_id", groupId)
      : Promise.resolve({ data: [] }),
    isMember
      ? supabase.from("lunch_photos").select("id, poll_id").eq("group_id", groupId)
      : Promise.resolve({ data: [] }),
  ]);

  const pollRows = (pollsData ?? []) as DbPollRow[];
  const nomRows = (nomsData ?? []) as DbNominationRow[];
  const voteRows = (votesData ?? []) as DbVoteRow[];
  const visitRows = (visitsData ?? []) as DbVisitRow[];

  const hasStaleOpenPoll = pollRows.some(
    (p) => p.status === "open" && p.expires_at && isRoomExpired(p.expires_at),
  );

  const allUserIds = [
    ...(membersData ?? []).map((m) => m.user_id as string),
    ...nomRows.map((n) => n.nominated_by),
    ...voteRows.map((v) => v.user_id),
  ];

  const [profileMap, hydratedPlaces] = await Promise.all([
    ctx.fetchProfileMetaMap(supabase, allUserIds),
    hydratePlaces(((placesData ?? []) as DbPlaceRow[]).map(mapPlace)),
    hasStaleOpenPoll ? ctx.expireStalePolls(supabase, groupId) : Promise.resolve(),
  ]);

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

  const lastVisitMap = buildLastVisitMap(visitRows);
  const nomsByPoll = new Map<string, DbNominationRow[]>();
  for (const nom of nomRows) {
    const list = nomsByPoll.get(nom.poll_id);
    if (list) list.push(nom);
    else nomsByPoll.set(nom.poll_id, [nom]);
  }
  const votesByPoll = new Map<string, DbVoteRow[]>();
  for (const vote of voteRows) {
    const list = votesByPoll.get(vote.poll_id);
    if (list) list.push(vote);
    else votesByPoll.set(vote.poll_id, [vote]);
  }
  const visitByPoll = new Map<string, DbVisitRow>();
  for (const visit of visitRows) {
    visitByPoll.set(visit.poll_id, visit);
  }
  const photoCountByPoll = new Map<string, number>();
  for (const row of (photoMetaData ?? []) as Array<{ id: string; poll_id: string }>) {
    photoCountByPoll.set(row.poll_id, (photoCountByPoll.get(row.poll_id) ?? 0) + 1);
  }

  const history: PollHistoryItem[] = pollRows.map((pRow) => {
    const poll = mapPoll(pRow);
    const expired = isRoomExpired(poll.expiresAt);
    const effectiveStatus = poll.status === "open" && expired ? "expired" : poll.status;
    const ranked = assembleRankedNominations(
      nomsByPoll.get(poll.id) ?? [],
      votesByPoll.get(poll.id) ?? [],
      hydratedPlaces,
      profileMap,
      lastVisitMap,
      userId,
    );
    const visitRow = visitByPoll.get(poll.id);
    const totalVotes = ranked.reduce((sum, n) => sum + n.voteCount, 0);
    return {
      poll: { ...poll, status: effectiveStatus },
      winningPlace: poll.winningPlaceId ? hydratedPlaces.get(poll.winningPlaceId) ?? null : null,
      visit: visitRow ? mapVisit(visitRow) : null,
      totalVotes,
      photoCount: photoCountByPoll.get(poll.id) ?? 0,
      nominations: ranked,
    };
  });

  const activeInv = invitesData?.[0];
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
    members,
    activeInvite,
    history,
    savedPlaces: isMember ? Array.from(hydratedPlaces.values()) : [],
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
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (input.name !== undefined) patch.name = input.name.trim();
  if (input.visibility !== undefined) patch.visibility = input.visibility;
  if (input.sessionType !== undefined) patch.session_type = input.sessionType;
  if (input.description !== undefined) patch.description = input.description?.trim() || null;
  if (input.meetingLat !== undefined) patch.meeting_lat = input.meetingLat;
  if (input.meetingLng !== undefined) patch.meeting_lng = input.meetingLng;
  if (input.meetingLabel !== undefined) patch.meeting_label = input.meetingLabel?.trim() || null;
  if (input.searchRadiusM !== undefined) patch.search_radius_m = input.searchRadiusM;

  const { data, error } = await supabase
    .from("groups")
    .update(patch)
    .eq("id", groupId)
    .select("*")
    .single();
  if (error) throw mapRpcError(error);
  await invalidatePublicCaches({ lobby: true, feed: true });
  return signGroupCover(mapGroup(data as DbGroupRow));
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
      expires_at: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(),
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
  if (role !== "owner") {
    throw new AppError("FORBIDDEN_OWNER_ONLY", "Chỉ chủ phòng mới được xóa thành viên.", 403);
  }
  if (targetUserId === userId) {
    throw new AppError("CANNOT_REMOVE_SELF", "Chủ phòng không thể tự xóa chính mình.", 400);
  }
  const { error } = await supabase
    .from("group_members")
    .delete()
    .eq("group_id", groupId)
    .eq("user_id", targetUserId);
  if (error) throw mapRpcError(error);
  await invalidatePublicCaches({ lobby: true, feed: true });
}


import {
  buildKeysetCursorFilter,
  clampPageLimit,
  decodeTimeIdCursor,
  encodeTimeIdCursor,
  sanitizeSearchToken,
} from "../../domain/pagination";
import { isRoomExpired } from "../../domain/room-expiry";
import { getVietnamDateString } from "../../domain/timezone";
import type {
  Group,
  GroupRole,
  LobbyRoomCard,
  PaginatedResult,
  PublicPhotoFeedItem,
} from "../../domain/types";
import { isSupabaseConfigured } from "../../env";
import {
  acquireLobbyWarmLock,
  type CachedLobbyBasePayload,
  type CachedLobbyStats,
  getCachedLobbyPage1,
  getCachedUserPhotoFeedPage1,
  getLobbyPage1RemainingTtl,
  getLobbyVersion,
  setCachedLobbyPage1,
  setCachedUserPhotoFeedPage1,
} from "../../redis/app-cache";
import { runInBackground } from "../../server/background";
import type { CursorPageOptions, ListLobbyRoomsOptions } from "../repository";
import type { SupabaseRepoContext } from "./context";
import {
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
  signR2Photos,
} from "./social-photos";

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
  const { data, error } = await supabase
    .from("group_members")
    .select("group_id, role, groups(meeting_lat, meeting_lng, meeting_label)")
    .eq("user_id", userId)
    .in("group_id", groupIds);
  if (error) throw mapRpcError(error);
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

  const [{ supabase, user }, cachedLobbyResult] = await Promise.all([
    ctx.readAuthContext(),
    isDefaultPage1
      ? getCachedLobbyPage1()
      : Promise.resolve({ payload: null, version: 0 }),
  ]);

  if (cachedLobbyResult.payload) {
    const activeGroups = cachedLobbyResult.payload.groups.filter(
      (g) => !isRoomExpired(g.expiresAt),
    );
    const items = await assembleLobbyCards(supabase, user?.id ?? null, {
      ...cachedLobbyResult.payload,
      groups: activeGroups,
    });
    return {
      items,
      nextCursor: cachedLobbyResult.payload.nextCursor,
      hasMore: cachedLobbyResult.payload.hasMore,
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
    const expectedVersion = cachedLobbyResult.version;
    runInBackground(() =>
      setCachedLobbyPage1({ ...base, nextCursor, hasMore }, expectedVersion),
    );
  }

  const items = await assembleLobbyCards(supabase, user?.id ?? null, base, memberships);
  return { items, nextCursor, hasMore };
}

export async function warmLobbyPage1CacheIfStale(ctx: SupabaseRepoContext): Promise<void> {
  if (!isSupabaseConfigured()) return;
  const remainingTtl = await getLobbyPage1RemainingTtl();
  if (remainingTtl === null || remainingTtl > 90) return;

  const acquired = await acquireLobbyWarmLock();
  if (!acquired) return;

  const versionBeforeFetch = await getLobbyVersion();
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
  await setCachedLobbyPage1({ ...base, nextCursor, hasMore }, versionBeforeFetch);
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

export async function fetchViewerJoinedPublicGroups(
  supabase: Awaited<ReturnType<SupabaseRepoContext["getServerClient"]>>,
  userId: string,
): Promise<Array<{ id: string; name: string }>> {
  const { data: joinedData, error } = await supabase
    .from("group_members")
    .select("group_id, groups!inner(id, name, visibility, deleted_at)")
    .eq("user_id", userId)
    .eq("groups.visibility", "public")
    .is("groups.deleted_at", null);

  if (error) {
    // Tuyệt đối không nuốt lỗi DB thành [] để tránh lưu Feed rỗng vào Redis cache (BUG 09)
    throw mapRpcError(error);
  }
  if (!joinedData) return [];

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

  let cachedFeedVersion: number | undefined;
  if (isDefaultPage1) {
    const cached = await getCachedUserPhotoFeedPage1(user.id);
    if (cached.page) return cached.page;
    cachedFeedVersion = cached.version;
  }

  const groups = await fetchViewerJoinedPublicGroups(supabase, user.id);
  if (groups.length === 0) {
    const emptyPage = { items: [], nextCursor: null, hasMore: false };
    if (isDefaultPage1) {
      runInBackground(() =>
        setCachedUserPhotoFeedPage1(user.id, emptyPage, cachedFeedVersion),
      );
    }
    return emptyPage;
  }

  const groupMap = new Map(groups.map((g) => [g.id, g]));
  const groupIds = groups.map((g) => g.id);
  const { data: photosData, error } =
    await queryLunchPhotosWithMediaFallback<DbPhotoWithLikesRow>(async (cols) => {
      let query = supabase
        .from("lunch_photos")
        .select(cols)
        .is("deleted_at", null)
        .in("group_id", groupIds);
      if (cursor) {
        query = query.or(buildKeysetCursorFilter(cursor));
      }
      const res = await query
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(limit + 1);
      return {
        data: res.data as unknown as DbPhotoWithLikesRow[] | null,
        error: res.error,
      };
    }, ", photo_likes(user_id)");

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
    runInBackground(() =>
      setCachedUserPhotoFeedPage1(user.id, page, cachedFeedVersion),
    );
  }
  return page;
}


import { encodeTimeIdCursor } from "../../domain/pagination";
import { rankNominations } from "../../domain/ranking";
import { isRoomExpired } from "../../domain/room-expiry";
import { getVietnamDateString } from "../../domain/timezone";
import type {
  DailyPoll,
  GroupRole,
  HydratedPlace,
  LunchPhoto,
  PlaceVisit,
  PollDetail,
  RoomComment,
  TodayPollPayload,
} from "../../domain/types";
import { invalidatePublicCaches } from "../../redis/app-cache";
import { AppError, type CreatePlaceInput } from "../repository";
import type { SupabaseRepoContext, SupabaseServerClient } from "./context";
import {
  type DbCommentRow,
  type DbNominationRow,
  type DbPhotoRow,
  type DbPlaceRow,
  type DbPollRow,
  type DbVisitRow,
  type DbVoteRow,
  mapPlace,
  mapPoll,
  mapRpcError,
  mapVisit,
  maskGroupLocationForNonMember,
  type ProfileMeta,
  signGroupCover,
} from "./mappers";
import { createOrGetPlace, hydratePlaces } from "./places";
import {
  type DbPhotoWithLikesRow,
  extractEmbeddedPhotoLikes,
  type PhotoLikeRow,
  signR2Photos,
} from "./social-photos";

export function buildLastVisitMap(visits: DbVisitRow[]): Map<string, string> {
  const lastVisitMap = new Map<string, string>();
  for (const v of visits) {
    const prev = lastVisitMap.get(v.place_id);
    if (!prev || v.visited_date > prev) {
      lastVisitMap.set(v.place_id, v.visited_date);
    }
  }
  return lastVisitMap;
}

export function assembleRankedNominations(
  nominations: DbNominationRow[],
  votes: DbVoteRow[],
  hydratedMap: Map<string, HydratedPlace>,
  profileMap: Map<string, ProfileMeta>,
  lastVisitMap: Map<string, string>,
  viewerId: string | null,
) {
  const votesByNomination = new Map<string, DbVoteRow[]>();
  for (const v of votes) {
    const list = votesByNomination.get(v.nomination_id);
    if (list) {
      list.push(v);
    } else {
      votesByNomination.set(v.nomination_id, [v]);
    }
  }

  return rankNominations(
    nominations
      .map((nom) => {
        const place = hydratedMap.get(nom.place_id);
        if (!place) return null;
        const nomVotes = votesByNomination.get(nom.id) ?? [];
        return {
          id: nom.id,
          pollId: nom.poll_id,
          groupId: nom.group_id,
          placeId: nom.place_id,
          nominatedBy: nom.nominated_by,
          nominatedByName: profileMap.get(nom.nominated_by)?.name || "Thành viên",
          nominationOrder: nom.nomination_order,
          createdAt: nom.created_at,
          place,
          voteCount: nomVotes.length,
          voterUserIds: nomVotes.map((v) => v.user_id),
          voterNames: nomVotes.map((v) => profileMap.get(v.user_id)?.name || "Thành viên"),
          votedByMe: Boolean(viewerId && nomVotes.some((v) => v.user_id === viewerId)),
          lastVisitedDate: lastVisitMap.get(nom.place_id) ?? null,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null),
  );
}

export function assemblePollDetail(params: {
  pollRow: DbPollRow;
  nominations: DbNominationRow[];
  votes: DbVoteRow[];
  visits: DbVisitRow[];
  hydratedMap: Map<string, HydratedPlace>;
  profileMap: Map<string, ProfileMeta>;
  photos: LunchPhoto[];
  totalMemberCount: number;
  viewerId: string | null;
}): PollDetail {
  const poll = mapPoll(params.pollRow);
  const lastVisitMap = buildLastVisitMap(params.visits);
  const ranked = assembleRankedNominations(
    params.nominations,
    params.votes,
    params.hydratedMap,
    params.profileMap,
    lastVisitMap,
    params.viewerId,
  );

  const pollVisitRow = params.visits.find((v) => v.poll_id === poll.id);
  const winningNomination = poll.winningNominationId
    ? ranked.find((r) => r.id === poll.winningNominationId) ?? null
    : null;

  const expired = isRoomExpired(poll.expiresAt);
  const effectiveStatus = poll.status === "open" && expired ? "expired" : poll.status;

  return {
    poll: { ...poll, status: effectiveStatus },
    nominations: ranked,
    uniqueVoterCount: new Set(params.votes.map((v) => v.user_id)).size,
    totalMemberCount: params.totalMemberCount,
    visit: pollVisitRow ? mapVisit(pollVisitRow) : null,
    photos: params.photos,
    winningNomination,
    isReadOnly: effectiveStatus !== "open",
  };
}

export async function buildPollDetailFromDb(
  ctx: SupabaseRepoContext,
  supabase: SupabaseServerClient,
  pollRow: DbPollRow,
  viewerId: string | null,
  viewerRole: GroupRole | null,
): Promise<PollDetail> {
  const poll = mapPoll(pollRow);
  const [
    { data: placesData },
    { data: nomsData },
    { data: votesData },
    { data: visitsData },
    { data: photosData },
    { data: likesData, error: likesErr },
    { count: memberCount },
  ] = await Promise.all([
    supabase.from("group_places").select("*").eq("group_id", poll.groupId),
    supabase
      .from("poll_nominations")
      .select("*")
      .eq("poll_id", poll.id)
      .order("nomination_order", { ascending: true }),
    supabase.from("poll_votes").select("nomination_id, poll_id, user_id").eq("poll_id", poll.id),
    supabase.from("place_visits").select("*").eq("group_id", poll.groupId),
    supabase
      .from("lunch_photos")
      .select("*")
      .eq("poll_id", poll.id)
      .order("created_at", { ascending: false }),
    supabase.from("photo_likes").select("photo_id, user_id").eq("group_id", poll.groupId),
    supabase
      .from("group_members")
      .select("user_id", { count: "exact", head: true })
      .eq("group_id", poll.groupId),
  ]);

  const nomRows = (nomsData ?? []) as DbNominationRow[];
  const voteRows = (votesData ?? []) as DbVoteRow[];
  const photoRows = (photosData ?? []) as DbPhotoRow[];
  const photoIdSet = new Set(photoRows.map((p) => p.id));
  const scopedLikes =
    !likesErr && likesData
      ? (likesData as PhotoLikeRow[]).filter((l) => photoIdSet.has(l.photo_id))
      : undefined;

  const userIds = [
    ...nomRows.map((n) => n.nominated_by),
    ...voteRows.map((v) => v.user_id),
    ...photoRows.map((p) => p.uploaded_by),
  ];
  const [profileMap, hydratedMap] = await Promise.all([
    ctx.fetchProfileMetaMap(userIds, viewerId),
    hydratePlaces(((placesData ?? []) as DbPlaceRow[]).map(mapPlace)),
  ]);

  const photos = await signR2Photos(
    supabase,
    photoRows,
    profileMap,
    viewerId,
    viewerRole === "owner",
    scopedLikes,
  );

  return assemblePollDetail({
    pollRow,
    nominations: nomRows,
    votes: voteRows,
    visits: (visitsData ?? []) as DbVisitRow[],
    hydratedMap,
    profileMap,
    photos,
    totalMemberCount: memberCount ?? 1,
    viewerId,
  });
}

export async function getTodayPoll(
  ctx: SupabaseRepoContext,
  groupId: string,
): Promise<TodayPollPayload> {
  const { supabase, groupRow, group: rawGroup, userId, role, isMember } =
    await ctx.getReadableGroupContext(groupId);
  const today = getVietnamDateString();

  if (!isMember) {
    const [group, { data: statsData }] = await Promise.all([
      signGroupCover(rawGroup, groupRow.cover_storage_path),
      ctx.callPublicRpc("rpc_lobby_room_stats", { p_group_ids: [groupId] }),
    ]);

    const memberCount = Array.isArray(statsData) && statsData[0]
      ? Number((statsData[0] as { member_count?: number | string }).member_count ?? 1)
      : 1;

    return {
      vietnamDate: today,
      group: maskGroupLocationForNonMember(group),
      myRole: null,
      isMember: false,
      isOwner: false,
      isAuthenticated: Boolean(userId),
      isExpired: isRoomExpired(group.expiresAt),
      memberCount,
      pollDetail: null,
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

  const [
    group,
    { count: memberCount },
    { data: pollsData },
    { data: photosData },
    { count: totalPhotoCount },
    { data: commentsData, error: commentsErr },
    { count: totalCommentCount },
    { data: placesData },
    { data: nomsData },
    { data: votesData },
    { data: visitsData },
  ] = await Promise.all([
    signGroupCover(rawGroup, groupRow.cover_storage_path),
    supabase
      .from("group_members")
      .select("user_id", { count: "exact", head: true })
      .eq("group_id", groupId),
    supabase
      .from("daily_polls")
      .select("*")
      .eq("group_id", groupId)
      .order("created_at", { ascending: false })
      .limit(5),
    supabase
      .from("lunch_photos")
      .select("*, photo_likes(user_id)")
      .eq("group_id", groupId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(PHOTO_PAGE_LIMIT + 1),
    supabase
      .from("lunch_photos")
      .select("id", { count: "exact", head: true })
      .eq("group_id", groupId),
    supabase
      .from("room_comments")
      .select("*")
      .eq("group_id", groupId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(COMMENT_PAGE_LIMIT + 1),
    supabase
      .from("room_comments")
      .select("id", { count: "exact", head: true })
      .eq("group_id", groupId),
    supabase.from("group_places").select("*").eq("group_id", groupId),
    supabase
      .from("poll_nominations")
      .select("*")
      .eq("group_id", groupId)
      .order("nomination_order", { ascending: true }),
    supabase.from("poll_votes").select("nomination_id, poll_id, user_id").eq("group_id", groupId),
    supabase.from("place_visits").select("*").eq("group_id", groupId),
  ]);

  const rows = (pollsData ?? []) as DbPollRow[];
  const pollRow =
    rows.find((p) => p.status === "open" && (!p.expires_at || !isRoomExpired(p.expires_at))) ??
    rows[0] ??
    null;
  const hasStaleOpenPoll = rows.some(
    (p) => p.status === "open" && p.expires_at && isRoomExpired(p.expires_at),
  );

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

  const nomRows = pollRow
    ? ((nomsData ?? []) as DbNominationRow[]).filter((n) => n.poll_id === pollRow.id)
    : [];
  const voteRows = pollRow
    ? ((votesData ?? []) as DbVoteRow[]).filter((v) => v.poll_id === pollRow.id)
    : [];
  const allUserIds = [
    ...photoRows.map((p) => p.uploaded_by),
    ...commentRows.map((c) => c.user_id),
    ...nomRows.map((n) => n.nominated_by),
    ...voteRows.map((v) => v.user_id),
  ];

  const [allProfiles, hydratedMap] = await Promise.all([
    ctx.fetchProfileMetaMap(allUserIds, userId),
    pollRow
      ? hydratePlaces(((placesData ?? []) as DbPlaceRow[]).map(mapPlace))
      : Promise.resolve(new Map<string, HydratedPlace>()),
    hasStaleOpenPoll ? ctx.expireStalePolls(groupId) : Promise.resolve(),
  ]);

  const photos = await signR2Photos(
    supabase,
    photoRows,
    allProfiles,
    userId,
    role === "owner",
    extractEmbeddedPhotoLikes(photoRows),
  );

  const resolvedMemberCount = memberCount ?? 1;
  const pollDetail = pollRow
    ? assemblePollDetail({
        pollRow,
        nominations: nomRows,
        votes: voteRows,
        visits: (visitsData ?? []) as DbVisitRow[],
        hydratedMap,
        profileMap: allProfiles,
        photos: photos.filter((p) => p.pollId === pollRow.id),
        totalMemberCount: resolvedMemberCount,
        viewerId: userId,
      })
    : null;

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
      canDelete: Boolean(userId && (role === "owner" || c.user_id === userId)),
    };
  });

  return {
    vietnamDate: today,
    group,
    myRole: role,
    isMember: true,
    isOwner: role === "owner",
    isAuthenticated: Boolean(userId),
    isExpired: isRoomExpired(group.expiresAt),
    memberCount: resolvedMemberCount,
    pollDetail,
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

async function loadPollDetailDirect(
  ctx: SupabaseRepoContext,
  supabase: SupabaseServerClient,
  groupId: string,
  pollId: string,
  userId: string | null,
  role: GroupRole | null,
): Promise<PollDetail> {
  const { data, error } = await supabase
    .from("daily_polls")
    .select("*")
    .eq("id", pollId)
    .eq("group_id", groupId)
    .maybeSingle();

  if (error) throw mapRpcError(error);
  if (!data) {
    throw new AppError("POLL_NOT_FOUND", "Không tìm thấy phiên hoạt động này.", 404);
  }
  return buildPollDetailFromDb(ctx, supabase, data as DbPollRow, userId, role);
}

export async function getPollDetail(
  ctx: SupabaseRepoContext,
  groupId: string,
  pollId: string,
): Promise<PollDetail> {
  const { supabase, userId, role, isMember } = await ctx.getReadableGroupContext(groupId);
  if (!isMember) {
    throw new AppError("FORBIDDEN", "Bạn cần tham gia phòng để xem bình chọn và ảnh chi tiết.", 403);
  }

  const { data, error } = await supabase
    .from("daily_polls")
    .select("*")
    .eq("id", pollId)
    .eq("group_id", groupId)
    .maybeSingle();

  if (error) throw mapRpcError(error);
  if (!data) {
    throw new AppError("POLL_NOT_FOUND", "Không tìm thấy phiên hoạt động này.", 404);
  }

  const row = data as DbPollRow;
  if (row.status === "open" && row.expires_at && isRoomExpired(row.expires_at)) {
    await ctx.expireStalePolls(groupId);
  }
  return buildPollDetailFromDb(ctx, supabase, row, userId, role);
}

export async function openDailyPoll(
  ctx: SupabaseRepoContext,
  groupId: string,
): Promise<DailyPoll> {
  const { role } = await ctx.requireMemberRole(groupId);
  if (role !== "owner") {
    throw new AppError("FORBIDDEN_OWNER_ONLY", "Chỉ chủ phòng mới được mở phiên mới.", 403);
  }
  const { data, error } = await ctx.callAuthenticatedRpc("rpc_open_daily_poll", {
    p_group_id: groupId,
  });
  if (error) throw mapRpcError(error);
  await invalidatePublicCaches({ lobby: true });
  return mapPoll(data as DbPollRow);
}

export async function nominatePlace(
  ctx: SupabaseRepoContext,
  groupId: string,
  pollId: string,
  input: CreatePlaceInput,
): Promise<PollDetail> {
  const { supabase, userId, role } = await ctx.requireMemberRole(groupId);
  const place = await createOrGetPlace(ctx, groupId, input);
  const { error } = await ctx.callAuthenticatedRpc("rpc_nominate_place", {
    p_poll_id: pollId,
    p_place_id: place.id,
  });
  if (error) throw mapRpcError(error);
  return loadPollDetailDirect(ctx, supabase, groupId, pollId, userId, role);
}

export async function setVote(
  ctx: SupabaseRepoContext,
  groupId: string,
  pollId: string,
  nominationId: string,
  selected: boolean,
): Promise<PollDetail> {
  const { supabase, userId, role } = await ctx.requireMemberRole(groupId);
  const { error } = await ctx.callAuthenticatedRpc("rpc_set_vote", {
    p_nomination_id: nominationId,
    p_selected: selected,
  });
  if (error) throw mapRpcError(error);
  return loadPollDetailDirect(ctx, supabase, groupId, pollId, userId, role);
}

export async function finalizePoll(
  ctx: SupabaseRepoContext,
  groupId: string,
  pollId: string,
  manualNominationId?: string | null,
): Promise<PollDetail> {
  const { supabase, userId, role } = await ctx.requireMemberRole(groupId);
  if (role !== "owner") {
    throw new AppError("FORBIDDEN_OWNER_ONLY", "Chỉ chủ phòng mới được chốt địa điểm.", 403);
  }
  const { error } = await ctx.callAuthenticatedRpc("rpc_finalize_poll", {
    p_poll_id: pollId,
    p_manual_nomination_id: manualNominationId ?? null,
  });
  if (error) throw mapRpcError(error);

  const pollDetail = await loadPollDetailDirect(ctx, supabase, groupId, pollId, userId, role);
  const win = pollDetail.winningNomination?.place;
  if (win) {
    const hasAddress = Boolean(
      win.displayAddress &&
        !win.displayAddress.toLowerCase().includes(win.displayName.toLowerCase()),
    );
    const meetingLabel = (
      hasAddress ? `${win.displayName} · ${win.displayAddress}` : win.displayName
    ).slice(0, 160);
    const patch: Record<string, unknown> = {
      meeting_label: meetingLabel,
      updated_at: new Date().toISOString(),
    };
    if (win.lat != null && win.lng != null) {
      patch.meeting_lat = win.lat;
      patch.meeting_lng = win.lng;
    }
    const { error: syncErr } = await supabase.from("groups").update(patch).eq("id", groupId);
    if (syncErr) {
      console.warn("[POLL_FINALIZE_SYNC_GROUP]", syncErr.message);
    }
  }

  await invalidatePublicCaches({ lobby: true });
  return pollDetail;
}

export async function confirmVisit(
  ctx: SupabaseRepoContext,
  groupId: string,
  pollId: string,
): Promise<PlaceVisit> {
  const { role } = await ctx.requireMemberRole(groupId);
  if (role !== "owner") {
    throw new AppError("FORBIDDEN_OWNER_ONLY", "Chỉ chủ phòng mới được xác nhận đã ghé.", 403);
  }
  const { data, error } = await ctx.callAuthenticatedRpc("rpc_confirm_visit", {
    p_poll_id: pollId,
  });
  if (error) throw mapRpcError(error);
  return mapVisit(data as DbVisitRow);
}


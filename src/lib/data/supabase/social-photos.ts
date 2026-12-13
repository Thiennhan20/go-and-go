import crypto from "node:crypto";
import {
  MAX_PHOTO_BYTES,
  MAX_THUMB_BYTES,
  sanitizeAndCompressImage,
  sanitizeThumbnailImage,
} from "../../domain/image-sanitizer";
import {
  clampPageLimit,
  decodeTimeIdCursor,
  encodeTimeIdCursor,
} from "../../domain/pagination";
import { buildGoogleMapsPlaceUrl } from "../../domain/places-categories";
import { isRoomExpired } from "../../domain/session-types";
import type { LunchPhoto, MealAlbumGroup, PaginatedResult, RoomComment } from "../../domain/types";
import { invalidatePublicCaches } from "../../redis/app-cache";
import {
  buildPostPhotoObjectKey,
  buildPostThumbObjectKey,
  createPresignedR2Url,
  createPresignedR2PutUrl,
  deleteObjectFromR2,
  headObjectFromR2,
  uploadBufferToR2,
} from "../../storage/r2";
import {
  AppError,
  type CommitDirectPhotoInput,
  type CreatePhotoUploadTicketInput,
  type CursorPageOptions,
  type DirectPhotoUploadTicket,
  type RoomCommentsPageOptions,
  type UploadPhotoInput,
} from "../repository";
import type { SupabaseRepoContext, SupabaseServerClient } from "./context";
import {
  type DbCommentRow,
  type DbPhotoRow,
  type DbPlaceRow,
  type DbPollRow,
  type DbVisitRow,
  mapPlace,
  mapPoll,
  mapRpcError,
  mapVisit,
  POST_PHOTO_URL_TTL,
  type ProfileMeta,
} from "./mappers";
import { hydratePlaces } from "./places";

export type PhotoLikeRow = { photo_id: string; user_id: string };

export type DbPhotoWithLikesRow = DbPhotoRow & {
  photo_likes?: Array<{ user_id: string }> | null;
};

export function extractEmbeddedPhotoLikes(
  rows: DbPhotoWithLikesRow[],
): PhotoLikeRow[] | undefined {
  if (rows.length === 0) return [];
  const extracted: PhotoLikeRow[] = [];
  for (const row of rows) {
    if (!Array.isArray(row.photo_likes)) {
      return undefined;
    }
    for (const like of row.photo_likes) {
      if (like && typeof like.user_id === "string") {
        extracted.push({ photo_id: row.id, user_id: like.user_id });
      }
    }
  }
  return extracted;
}

export async function signR2Photos(
  supabase: SupabaseServerClient,
  rows: DbPhotoRow[],
  profileMap: Map<string, ProfileMeta>,
  viewerId: string | null,
  viewerIsOwner: boolean,
  preloadedLikes?: PhotoLikeRow[],
): Promise<LunchPhoto[]> {
  if (rows.length === 0) return [];

  const likeStats = new Map<string, { count: number; likedByMe: boolean }>();
  let likesData: PhotoLikeRow[] | null = preloadedLikes ?? null;
  if (!likesData) {
    const photoIds = rows.map((r) => r.id);
    const { data, error: likesErr } = await supabase
      .from("photo_likes")
      .select("photo_id, user_id")
      .in("photo_id", photoIds);
    if (!likesErr && data) {
      likesData = data as PhotoLikeRow[];
    }
  }
  if (likesData) {
    for (const row of likesData) {
      const pid = row.photo_id;
      const uid = row.user_id;
      const prev = likeStats.get(pid) ?? { count: 0, likedByMe: false };
      prev.count += 1;
      if (viewerId && uid === viewerId) {
        prev.likedByMe = true;
      }
      likeStats.set(pid, prev);
    }
  }

  return Promise.all(
    rows.map(async (r) => {
      const thumbPath = r.thumbnail_storage_path ?? null;
      const [signedUrl, thumbnailUrl] = await Promise.all([
        createPresignedR2Url(r.storage_path, POST_PHOTO_URL_TTL),
        thumbPath
          ? createPresignedR2Url(thumbPath, POST_PHOTO_URL_TTL)
          : Promise.resolve(""),
      ]);
      const locLabel = r.location_label ?? null;
      const locLat = r.location_lat ?? null;
      const locLng = r.location_lng ?? null;
      const googleMapsUrl =
        locLat != null && locLng != null
          ? buildGoogleMapsPlaceUrl({
              name: "",
              lat: locLat,
              lng: locLng,
            })
          : locLabel
            ? buildGoogleMapsPlaceUrl({
                name: locLabel,
              })
            : null;
      const meta = profileMap.get(r.uploaded_by);
      const stat = likeStats.get(r.id) ?? { count: 0, likedByMe: false };

      return {
        id: r.id,
        groupId: r.group_id,
        pollId: r.poll_id,
        uploadedBy: r.uploaded_by,
        uploadedByName: meta?.name || "Thành viên",
        uploadedByAvatarUrl: meta?.avatarUrl ?? null,
        storagePath: r.storage_path,
        thumbnailStoragePath: thumbPath,
        caption: r.caption,
        locationLabel: locLabel,
        locationLat: locLat,
        locationLng: locLng,
        googleMapsUrl,
        mimeType: r.mime_type,
        sizeBytes: r.size_bytes,
        width: r.width,
        height: r.height,
        createdAt: r.created_at,
        signedUrl,
        thumbnailUrl: thumbnailUrl || signedUrl,
        canDelete: Boolean(viewerId && (viewerIsOwner || r.uploaded_by === viewerId)),
        likeCount: stat.count,
        likedByMe: stat.likedByMe,
      };
    }),
  );
}

export async function listPhotoAlbum(
  ctx: SupabaseRepoContext,
  groupId: string,
): Promise<MealAlbumGroup[]> {
  const { supabase, userId, role, isMember } = await ctx.getReadableGroupContext(groupId);
  if (!isMember) return [];
  const [
    { data: pollsData },
    { data: placesData },
    { data: visitsData },
    { data: photosData },
    { data: likesData, error: likesErr },
  ] = await Promise.all([
    supabase
      .from("daily_polls")
      .select("*")
      .eq("group_id", groupId)
      .order("created_at", { ascending: false }),
    supabase.from("group_places").select("*").eq("group_id", groupId),
    supabase.from("place_visits").select("*").eq("group_id", groupId),
    supabase
      .from("lunch_photos")
      .select("*")
      .eq("group_id", groupId)
      .order("created_at", { ascending: false }),
    supabase.from("photo_likes").select("photo_id, user_id").eq("group_id", groupId),
  ]);

  const uploaderIds = ((photosData ?? []) as DbPhotoRow[]).map((p) => p.uploaded_by);
  const [profileMap, hydratedPlaces] = await Promise.all([
    ctx.fetchProfileMetaMap(supabase, uploaderIds),
    hydratePlaces(((placesData ?? []) as DbPlaceRow[]).map(mapPlace)),
  ]);
  const allPhotos = await signR2Photos(
    supabase,
    (photosData ?? []) as DbPhotoRow[],
    profileMap,
    userId,
    role === "owner",
    !likesErr && likesData ? (likesData as PhotoLikeRow[]) : undefined,
  );

  return ((pollsData ?? []) as DbPollRow[])
    .map((pRow) => {
      const poll = mapPoll(pRow);
      const photos = allPhotos.filter((ph) => ph.pollId === poll.id);
      if (poll.status !== "finalized" && photos.length === 0) {
        return null;
      }
      const visitRow = ((visitsData ?? []) as DbVisitRow[]).find((v) => v.poll_id === poll.id);
      return {
        poll,
        winningPlace: poll.winningPlaceId ? hydratedPlaces.get(poll.winningPlaceId) ?? null : null,
        visit: visitRow ? mapVisit(visitRow) : null,
        photos,
      };
    })
    .filter((x): x is MealAlbumGroup => x !== null);
}

export async function listRoomPhotosPage(
  ctx: SupabaseRepoContext,
  groupId: string,
  options: CursorPageOptions = {},
): Promise<PaginatedResult<LunchPhoto>> {
  const { supabase, userId, role, isMember } = await ctx.getReadableGroupContext(groupId);
  if (!isMember) return { items: [], nextCursor: null, hasMore: false };

  const limit = clampPageLimit(options.limit, 12, 30);
  const cursor = decodeTimeIdCursor(options.cursor);

  let query = supabase
    .from("lunch_photos")
    .select("*, photo_likes(user_id)")
    .eq("group_id", groupId);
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

  if (pageRows.length === 0) {
    return { items: [], nextCursor: null, hasMore: false };
  }

  const profileMap = await ctx.fetchProfileMetaMap(
    supabase,
    pageRows.map((p) => p.uploaded_by),
  );
  const items = await signR2Photos(
    supabase,
    pageRows,
    profileMap,
    userId,
    role === "owner",
    extractEmbeddedPhotoLikes(pageRows),
  );
  return { items, nextCursor, hasMore };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalizePhotoMetadata(input: {
  caption?: string | null;
  locationLabel?: string | null;
}): { caption: string | null; locationLabel: string | null } {
  const caption = input.caption?.trim() || null;
  if (caption && caption.length > 140) {
    throw new AppError("INVALID_CAPTION", "Chú thích tối đa 140 ký tự.", 400);
  }
  const locationLabel = input.locationLabel?.trim() || null;
  if (locationLabel && locationLabel.length > 160) {
    throw new AppError("INVALID_LOCATION", "Tên địa điểm tối đa 160 ký tự.", 400);
  }
  return { caption, locationLabel };
}

async function assertPollAcceptsPhotos(
  supabase: SupabaseServerClient,
  groupId: string,
  pollId: string,
) {
  const { data: pollData } = await supabase
    .from("daily_polls")
    .select("id, status, expires_at")
    .eq("id", pollId)
    .eq("group_id", groupId)
    .maybeSingle();

  if (!pollData) {
    throw new AppError("POLL_NOT_FOUND", "Không tìm thấy phiên hoạt động này.", 404);
  }
  if (
    pollData.status === "expired" ||
    (pollData.expires_at && isRoomExpired(pollData.expires_at))
  ) {
    throw new AppError(
      "PHOTO_NOT_ALLOWED",
      "Phòng đã hết hạn 24 giờ nên không thể đăng thêm ảnh.",
      409,
    );
  }
}

async function insertLunchPhotoWithThumbFallback(
  supabase: SupabaseServerClient,
  payload: Record<string, unknown>,
  thumbKey: string | null,
): Promise<{ row: DbPhotoRow | null; error: { message?: string; code?: string } | null; droppedThumb: boolean }> {
  const firstAttempt = await supabase
    .from("lunch_photos")
    .insert(thumbKey ? { ...payload, thumbnail_storage_path: thumbKey } : payload)
    .select("*")
    .single();

  if (!firstAttempt.error) {
    return { row: firstAttempt.data as DbPhotoRow, error: null, droppedThumb: false };
  }

  const errMsg = firstAttempt.error.message || "";
  const errCode = firstAttempt.error.code || "";
  if (thumbKey && (errCode === "42703" || errMsg.includes("thumbnail_storage_path"))) {
    const retry = await supabase
      .from("lunch_photos")
      .insert(payload)
      .select("*")
      .single();
    return {
      row: (retry.data as DbPhotoRow | null) ?? null,
      error: retry.error,
      droppedThumb: true,
    };
  }

  return { row: null, error: firstAttempt.error, droppedThumb: false };
}

export async function createDirectPhotoUploadTicket(
  ctx: SupabaseRepoContext,
  groupId: string,
  pollId: string,
  input: CreatePhotoUploadTicketInput,
): Promise<DirectPhotoUploadTicket> {
  const { supabase } = await ctx.requireMemberRole(groupId);
  if (!Number.isFinite(input.sizeBytes) || input.sizeBytes <= 0 || input.sizeBytes > MAX_PHOTO_BYTES) {
    throw new AppError("INVALID_IMAGE", "Ảnh vượt quá giới hạn 5 MB hoặc không hợp lệ.", 400);
  }
  const hasThumb =
    typeof input.thumbSizeBytes === "number" &&
    Number.isFinite(input.thumbSizeBytes) &&
    input.thumbSizeBytes > 0;
  if (hasThumb && input.thumbSizeBytes! > MAX_THUMB_BYTES) {
    throw new AppError("INVALID_IMAGE", "Ảnh thu nhỏ vượt quá giới hạn 1 MB.", 400);
  }

  await assertPollAcceptsPhotos(supabase, groupId, pollId);

  const photoId = crypto.randomUUID();
  const objectKey = buildPostPhotoObjectKey(groupId, pollId, photoId);
  const thumbKey = hasThumb ? buildPostThumbObjectKey(groupId, pollId, photoId) : null;
  const expiresIn = 120;

  const [uploadUrl, thumbUploadUrl] = await Promise.all([
    createPresignedR2PutUrl(objectKey, "image/jpeg", expiresIn),
    thumbKey ? createPresignedR2PutUrl(thumbKey, "image/jpeg", expiresIn) : Promise.resolve(null),
  ]);

  return {
    photoId,
    objectKey,
    thumbKey,
    uploadUrl,
    thumbUploadUrl,
    expiresIn,
  };
}

export async function commitDirectLunchPhoto(
  ctx: SupabaseRepoContext,
  groupId: string,
  pollId: string,
  input: CommitDirectPhotoInput,
): Promise<LunchPhoto> {
  const { supabase, userId, role } = await ctx.requireMemberRole(groupId);
  const { caption, locationLabel } = normalizePhotoMetadata(input);

  if (!UUID_RE.test(input.photoId)) {
    throw new AppError("INVALID_PHOTO_ID", "Mã ảnh tải lên không hợp lệ.", 400);
  }
  const expectedKey = buildPostPhotoObjectKey(groupId, pollId, input.photoId);
  if (input.objectKey !== expectedKey) {
    throw new AppError("INVALID_STORAGE_KEY", "Đường dẫn lưu trữ ảnh không khớp.", 400);
  }

  const expectedThumbKey = input.thumbKey
    ? buildPostThumbObjectKey(groupId, pollId, input.photoId)
    : null;
  if (input.thumbKey && input.thumbKey !== expectedThumbKey) {
    throw new AppError("INVALID_STORAGE_KEY", "Đường dẫn ảnh thu nhỏ không khớp.", 400);
  }

  await assertPollAcceptsPhotos(supabase, groupId, pollId);

  const [headFull, headThumb] = await Promise.all([
    headObjectFromR2(expectedKey),
    expectedThumbKey ? headObjectFromR2(expectedThumbKey) : Promise.resolve(null),
  ]);

  if (!headFull || headFull.contentLength <= 0 || headFull.contentLength > MAX_PHOTO_BYTES) {
    await Promise.all([
      deleteObjectFromR2(expectedKey).catch(() => {}),
      expectedThumbKey ? deleteObjectFromR2(expectedThumbKey).catch(() => {}) : Promise.resolve(),
    ]);
    throw new AppError("INVALID_IMAGE", "Ảnh tải lên R2 không hợp lệ hoặc vượt quá 5 MB.", 400);
  }

  const validThumbKey =
    expectedThumbKey &&
    headThumb &&
    headThumb.contentLength > 0 &&
    headThumb.contentLength <= MAX_THUMB_BYTES
      ? expectedThumbKey
      : null;

  if (expectedThumbKey && !validThumbKey) {
    await deleteObjectFromR2(expectedThumbKey).catch(() => {});
  }

  const cleanWidth =
    typeof input.width === "number" && Number.isFinite(input.width) && input.width > 0
      ? Math.round(input.width)
      : null;
  const cleanHeight =
    typeof input.height === "number" && Number.isFinite(input.height) && input.height > 0
      ? Math.round(input.height)
      : null;

  const { row, error: insertErr, droppedThumb } = await insertLunchPhotoWithThumbFallback(
    supabase,
    {
      id: input.photoId,
      group_id: groupId,
      poll_id: pollId,
      uploaded_by: userId,
      storage_path: expectedKey,
      caption,
      location_label: locationLabel,
      location_lat: input.locationLat ?? null,
      location_lng: input.locationLng ?? null,
      mime_type: "image/jpeg",
      size_bytes: headFull.contentLength,
      width: cleanWidth,
      height: cleanHeight,
    },
    validThumbKey,
  );

  if (insertErr || !row) {
    await Promise.all([
      deleteObjectFromR2(expectedKey).catch(() => {}),
      validThumbKey ? deleteObjectFromR2(validThumbKey).catch(() => {}) : Promise.resolve(),
    ]);
    throw mapRpcError(insertErr ?? {});
  }

  if (droppedThumb && validThumbKey) {
    await deleteObjectFromR2(validThumbKey).catch(() => {});
  }

  const profileMap = await ctx.fetchProfileMetaMap(supabase, [userId]);
  const [signed] = await Promise.all([
    signR2Photos(supabase, [row], profileMap, userId, role === "owner", []),
    invalidatePublicCaches({ lobby: true, feed: true }),
  ]);
  return signed[0];
}

export async function uploadLunchPhoto(
  ctx: SupabaseRepoContext,
  groupId: string,
  pollId: string,
  input: UploadPhotoInput,
): Promise<LunchPhoto> {
  const { supabase, userId, role } = await ctx.requireMemberRole(groupId);
  const { caption, locationLabel } = normalizePhotoMetadata(input);

  await assertPollAcceptsPhotos(supabase, groupId, pollId);

  const [sanitized, sanitizedThumb] = await Promise.all([
    sanitizeAndCompressImage(input.fileBuffer),
    input.thumbBuffer && input.thumbBuffer.length > 0
      ? sanitizeThumbnailImage(input.thumbBuffer).catch(() => null)
      : Promise.resolve(null),
  ]);

  const photoId = crypto.randomUUID();
  const objectKey = buildPostPhotoObjectKey(groupId, pollId, photoId);
  const thumbKey = sanitizedThumb ? buildPostThumbObjectKey(groupId, pollId, photoId) : null;

  await Promise.all([
    uploadBufferToR2(objectKey, sanitized.buffer, sanitized.mimeType),
    thumbKey && sanitizedThumb
      ? uploadBufferToR2(thumbKey, sanitizedThumb.buffer, sanitizedThumb.mimeType)
      : Promise.resolve(),
  ]);

  const { row, error: insertErr, droppedThumb } = await insertLunchPhotoWithThumbFallback(
    supabase,
    {
      id: photoId,
      group_id: groupId,
      poll_id: pollId,
      uploaded_by: userId,
      storage_path: objectKey,
      caption,
      location_label: locationLabel,
      location_lat: input.locationLat ?? null,
      location_lng: input.locationLng ?? null,
      mime_type: sanitized.mimeType,
      size_bytes: sanitized.sizeBytes,
      width: sanitized.width,
      height: sanitized.height,
    },
    thumbKey,
  );

  if (insertErr || !row) {
    await Promise.all([
      deleteObjectFromR2(objectKey).catch(() => {}),
      thumbKey ? deleteObjectFromR2(thumbKey).catch(() => {}) : Promise.resolve(),
    ]);
    throw mapRpcError(insertErr ?? {});
  }

  if (droppedThumb && thumbKey) {
    await deleteObjectFromR2(thumbKey).catch(() => {});
  }

  const profileMap = await ctx.fetchProfileMetaMap(supabase, [userId]);
  const [signed] = await Promise.all([
    signR2Photos(supabase, [row], profileMap, userId, role === "owner", []),
    invalidatePublicCaches({ lobby: true, feed: true }),
  ]);
  return signed[0];
}

export async function refreshPhotoSignedUrl(
  ctx: SupabaseRepoContext,
  groupId: string,
  photoId: string,
): Promise<string> {
  const { supabase } = await ctx.requireMemberRole(groupId);
  const { data: row } = await supabase
    .from("lunch_photos")
    .select("storage_path")
    .eq("id", photoId)
    .eq("group_id", groupId)
    .maybeSingle();

  if (!row) {
    throw new AppError("PHOTO_NOT_FOUND", "Không tìm thấy ảnh này.", 404);
  }

  const url = await createPresignedR2Url(row.storage_path, POST_PHOTO_URL_TTL);
  if (!url) {
    throw new AppError("SIGNED_URL_FAILED", "Không thể cấp liên kết tải ảnh từ R2.", 500);
  }
  return url;
}

export async function deleteLunchPhoto(
  ctx: SupabaseRepoContext,
  groupId: string,
  photoId: string,
): Promise<void> {
  const { supabase } = await ctx.requireMemberRole(groupId);
  const { data: row } = await supabase
    .from("lunch_photos")
    .select("*")
    .eq("id", photoId)
    .eq("group_id", groupId)
    .maybeSingle();

  if (!row) {
    throw new AppError("PHOTO_NOT_FOUND", "Không tìm thấy ảnh này.", 404);
  }

  const photoRow = row as DbPhotoRow;
  const { error } = await supabase
    .from("lunch_photos")
    .delete()
    .eq("id", photoId)
    .eq("group_id", groupId);
  if (error) throw mapRpcError(error);

  await Promise.all([
    deleteObjectFromR2(photoRow.storage_path).catch(() => {}),
    photoRow.thumbnail_storage_path
      ? deleteObjectFromR2(photoRow.thumbnail_storage_path).catch(() => {})
      : Promise.resolve(),
    invalidatePublicCaches({ lobby: true, feed: true }),
  ]);
}

export async function togglePhotoLike(
  ctx: SupabaseRepoContext,
  groupId: string,
  photoId: string,
): Promise<{ liked: boolean; likeCount: number }> {
  const { supabase, userId } = await ctx.requireMemberRole(groupId);

  const { data: groupData } = await supabase
    .from("groups")
    .select("expires_at")
    .eq("id", groupId)
    .maybeSingle();

  if (!groupData) {
    throw new AppError("GROUP_NOT_FOUND", "Không tìm thấy phòng này.", 404);
  }
  if (groupData.expires_at && isRoomExpired(groupData.expires_at)) {
    throw new AppError("POLL_EXPIRED", "Phòng đã hết hạn 24 giờ nên chỉ được phép xem.", 409);
  }

  const { data: photoRow } = await supabase
    .from("lunch_photos")
    .select("id")
    .eq("id", photoId)
    .eq("group_id", groupId)
    .maybeSingle();
  if (!photoRow) {
    throw new AppError("PHOTO_NOT_FOUND", "Không tìm thấy ảnh này trong phòng.", 404);
  }

  const { data: existing } = await supabase
    .from("photo_likes")
    .select("id")
    .eq("photo_id", photoId)
    .eq("user_id", userId)
    .maybeSingle();

  let liked = false;
  if (existing) {
    const { error } = await supabase
      .from("photo_likes")
      .delete()
      .eq("id", existing.id)
      .eq("user_id", userId);
    if (error) throw mapRpcError(error);
    liked = false;
  } else {
    const { error } = await supabase.from("photo_likes").insert({
      photo_id: photoId,
      group_id: groupId,
      user_id: userId,
    });
    if (error) throw mapRpcError(error);
    liked = true;
  }

  const [{ count }] = await Promise.all([
    supabase
      .from("photo_likes")
      .select("*", { count: "exact", head: true })
      .eq("photo_id", photoId),
    invalidatePublicCaches({ lobby: true, feed: true }),
  ]);

  return { liked, likeCount: count ?? 0 };
}

function mapRoomCommentRow(
  row: DbCommentRow,
  profileMap: Map<string, ProfileMeta>,
  userId: string | null,
  role: string | null,
): RoomComment {
  const meta = profileMap.get(row.user_id);
  return {
    id: row.id,
    groupId: row.group_id,
    userId: row.user_id,
    authorName: meta?.name || "Thành viên",
    authorAvatarUrl: meta?.avatarUrl ?? null,
    content: row.content,
    createdAt: row.created_at,
    canDelete: Boolean(userId && (role === "owner" || row.user_id === userId)),
  };
}

export async function listRoomComments(
  ctx: SupabaseRepoContext,
  groupId: string,
): Promise<RoomComment[]> {
  const { supabase, userId, role } = await ctx.requireMemberRole(groupId);
  const { data, error } = await supabase
    .from("room_comments")
    .select("*")
    .eq("group_id", groupId)
    .order("created_at", { ascending: true });

  if (error) throw mapRpcError(error);
  const rows = (data ?? []) as DbCommentRow[];
  const profileMap = await ctx.fetchProfileMetaMap(
    supabase,
    rows.map((r) => r.user_id),
  );

  return rows.map((c) => mapRoomCommentRow(c, profileMap, userId, role));
}

export async function listRoomCommentsPage(
  ctx: SupabaseRepoContext,
  groupId: string,
  options: RoomCommentsPageOptions = {},
): Promise<PaginatedResult<RoomComment>> {
  const { supabase, userId, role } = await ctx.requireMemberRole(groupId);
  const limit = clampPageLimit(options.limit, 20, 50);
  const before = decodeTimeIdCursor(options.before);

  let query = supabase.from("room_comments").select("*").eq("group_id", groupId);
  if (before) {
    query = query.or(
      `created_at.lt."${before.ts}",and(created_at.eq."${before.ts}",id.lt."${before.id}")`,
    );
  }

  const { data, error } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit + 1);

  if (error) throw mapRpcError(error);

  const rawRows = (data ?? []) as DbCommentRow[];
  const hasMore = rawRows.length > limit;
  const descRows = hasMore ? rawRows.slice(0, limit) : rawRows;
  const ascRows = [...descRows].reverse();
  const oldestRow = ascRows[0];
  const nextCursor =
    hasMore && oldestRow ? encodeTimeIdCursor(oldestRow.created_at, oldestRow.id) : null;

  if (ascRows.length === 0) {
    return { items: [], nextCursor: null, hasMore: false };
  }

  const profileMap = await ctx.fetchProfileMetaMap(
    supabase,
    ascRows.map((r) => r.user_id),
  );
  const items = ascRows.map((c) => mapRoomCommentRow(c, profileMap, userId, role));
  return { items, nextCursor, hasMore };
}

export async function addRoomComment(
  ctx: SupabaseRepoContext,
  groupId: string,
  content: string,
): Promise<RoomComment> {
  const { supabase, userId, role } = await ctx.requireMemberRole(groupId);
  const trimmed = content.trim();
  if (!trimmed || trimmed.length > 500) {
    throw new AppError("INVALID_COMMENT", "Bình luận phải từ 1 đến 500 ký tự.", 400);
  }

  const { data: groupData } = await supabase
    .from("groups")
    .select("expires_at")
    .eq("id", groupId)
    .maybeSingle();

  if (!groupData) {
    throw new AppError("GROUP_NOT_FOUND", "Không tìm thấy phòng này.", 404);
  }
  if (groupData.expires_at && isRoomExpired(groupData.expires_at)) {
    throw new AppError("POLL_EXPIRED", "Phòng đã hết hạn 24 giờ nên chỉ được phép xem.", 409);
  }

  const { data, error } = await supabase
    .from("room_comments")
    .insert({
      group_id: groupId,
      user_id: userId,
      content: trimmed,
    })
    .select("*")
    .single();

  if (error) throw mapRpcError(error);
  const row = data as DbCommentRow;
  const [profileMap] = await Promise.all([
    ctx.fetchProfileMetaMap(supabase, [userId]),
    invalidatePublicCaches({ lobby: true }),
  ]);
  const meta = profileMap.get(userId);

  return {
    id: row.id,
    groupId: row.group_id,
    userId: row.user_id,
    authorName: meta?.name || "Thành viên",
    authorAvatarUrl: meta?.avatarUrl ?? null,
    content: row.content,
    createdAt: row.created_at,
    canDelete: role === "owner" || row.user_id === userId,
  };
}

export async function deleteRoomComment(
  ctx: SupabaseRepoContext,
  groupId: string,
  commentId: string,
): Promise<void> {
  const { supabase } = await ctx.requireMemberRole(groupId);
  const { data: row } = await supabase
    .from("room_comments")
    .select("id")
    .eq("id", commentId)
    .eq("group_id", groupId)
    .maybeSingle();

  if (!row) {
    throw new AppError("COMMENT_NOT_FOUND", "Không tìm thấy bình luận này.", 404);
  }

  const { error } = await supabase
    .from("room_comments")
    .delete()
    .eq("id", commentId)
    .eq("group_id", groupId);
  if (error) throw mapRpcError(error);
  await invalidatePublicCaches({ lobby: true });
}


import crypto from "node:crypto";
import {
  detectImageMime,
  MAX_PHOTO_BYTES,
  MAX_THUMB_BYTES,
  sanitizeAndCompressImage,
  sanitizeThumbnailImage,
} from "../../domain/image-sanitizer";
import {
  buildKeysetCursorFilter,
  clampPageLimit,
  decodeTimeIdCursor,
  encodeTimeIdCursor,
} from "../../domain/pagination";
import { buildGoogleMapsPlaceUrl } from "../../domain/places-categories";
import type { LunchPhoto, PaginatedResult, RoomComment } from "../../domain/types";
import { invalidatePublicCaches } from "../../redis/app-cache";
import { runInBackground } from "../../server/background";
import {
  buildPostPhotoObjectKey,
  buildPostThumbObjectKey,
  createPresignedR2PutUrl,
  createPresignedR2Url,
  deleteObjectFromR2,
  headObjectFromR2,
  readR2ObjectHeadBytes,
  uploadBufferToR2,
} from "../../storage/r2";
import {
  enqueueR2CleanupKeys,
  processR2CleanupQueue,
} from "../../storage/r2-cleanup-queue";
import { broadcastRoomSyncEvent } from "../../supabase/realtime-broadcast";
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
  mapRpcError,
  POST_PHOTO_URL_TTL,
  type ProfileMeta,
} from "./mappers";

export const LUNCH_PHOTO_SELECT_COLUMNS =
  "id, group_id, uploaded_by, storage_path, thumbnail_storage_path, caption, location_label, location_lat, location_lng, mime_type, size_bytes, width, height, created_at";

export const ROOM_COMMENT_SELECT_COLUMNS =
  "id, group_id, user_id, content, created_at";

export type PhotoLikeRow = { photo_id: string; user_id: string };

export type DbPhotoWithLikesRow = DbPhotoRow & {
  photo_likes?: Array<{ user_id: string }> | null;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PENDING_TICKET_TTL_MS = 15 * 60_000;

function isMissingTableOrColumnError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    error.code === "42703" ||
    /does not exist|schema cache/i.test(error.message ?? "")
  );
}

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
        uploadedBy: r.uploaded_by,
        uploadedByName: meta?.name || "Thành viên",
        uploadedByAvatarUrl: meta?.avatarUrl ?? null,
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
    .select(`${LUNCH_PHOTO_SELECT_COLUMNS}, photo_likes(user_id)`)
    .eq("group_id", groupId)
    .is("deleted_at", null);
  if (cursor) {
    query = query.or(buildKeysetCursorFilter(cursor));
  }

  const [{ data: photosData, error }, countRes] = await Promise.all([
    query
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(limit + 1),
    !cursor
      ? supabase
          .from("lunch_photos")
          .select("id", { count: "exact", head: true })
          .eq("group_id", groupId)
          .is("deleted_at", null)
      : Promise.resolve({ count: null, error: null }),
  ]);

  if (error) throw mapRpcError(error);

  const rawRows = (photosData ?? []) as unknown as DbPhotoWithLikesRow[];
  const hasMore = rawRows.length > limit;
  const pageRows = hasMore ? rawRows.slice(0, limit) : rawRows;
  const lastRow = pageRows[pageRows.length - 1];
  const nextCursor =
    hasMore && lastRow ? encodeTimeIdCursor(lastRow.created_at, lastRow.id) : null;
  const totalCount =
    !cursor && !countRes.error && typeof countRes.count === "number"
      ? countRes.count
      : undefined;

  if (pageRows.length === 0) {
    return {
      items: [],
      nextCursor: null,
      hasMore: false,
      ...(totalCount !== undefined ? { totalCount } : {}),
    };
  }

  const profileMap = await ctx.fetchProfileMetaMap(
    pageRows.map((p) => p.uploaded_by),
    userId,
  );
  const items = await signR2Photos(
    supabase,
    pageRows,
    profileMap,
    userId,
    role === "owner",
    extractEmbeddedPhotoLikes(pageRows),
  );
  return {
    items,
    nextCursor,
    hasMore,
    ...(totalCount !== undefined ? { totalCount } : {}),
  };
}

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

async function assertGroupAcceptsPhotos(
  supabase: SupabaseServerClient,
  groupId: string,
): Promise<{ visibility: "public" | "private" }> {
  const { data: groupData, error } = await supabase
    .from("groups")
    .select("id, visibility")
    .eq("id", groupId)
    .is("deleted_at", null)
    .maybeSingle();

  if (error) {
    throw mapRpcError(error);
  }
  if (!groupData) {
    throw new AppError("GROUP_NOT_FOUND", "Không tìm thấy phòng này.", 404);
  }
  return {
    visibility: (groupData as { visibility?: string }).visibility === "private" ? "private" : "public",
  };
}

async function insertLunchPhotoWithThumbFallback(
  supabase: SupabaseServerClient,
  payload: Record<string, unknown>,
  thumbKey: string | null,
): Promise<{ row: DbPhotoRow | null; error: { message?: string; code?: string } | null; droppedThumb: boolean }> {
  const firstAttempt = await supabase
    .from("lunch_photos")
    .insert(thumbKey ? { ...payload, thumbnail_storage_path: thumbKey } : payload)
    .select(LUNCH_PHOTO_SELECT_COLUMNS)
    .single();

  if (!firstAttempt.error) {
    return { row: firstAttempt.data as unknown as DbPhotoRow, error: null, droppedThumb: false };
  }

  const errMsg = firstAttempt.error.message || "";
  const errCode = firstAttempt.error.code || "";
  if (thumbKey && (errCode === "42703" || errMsg.includes("thumbnail_storage_path"))) {
    const retry = await supabase
      .from("lunch_photos")
      .insert(payload)
      .select(LUNCH_PHOTO_SELECT_COLUMNS)
      .single();
    return {
      row: (retry.data as unknown as DbPhotoRow | null) ?? null,
      error: retry.error,
      droppedThumb: true,
    };
  }

  return { row: null, error: firstAttempt.error, droppedThumb: false };
}

function scheduleQueueCleanup(ctx: SupabaseRepoContext, keys: string[], reason: string) {
  if (keys.length === 0) return;
  const admin = ctx.getAdminClient();
  runInBackground(async () => {
    try {
      const enq = await enqueueR2CleanupKeys(admin, keys, reason);
      if (enq.mode === "queue" && enq.queuedCount > 0) {
        await processR2CleanupQueue(admin, { batchSize: Math.min(20, enq.queuedCount), maxDurationMs: 10_000 });
      }
    } catch (err) {
      console.error("[PHOTO_R2_CLEANUP_QUEUE_ERROR]", { reason, count: keys.length, err });
    }
  });
}

async function resolveIdempotentExistingPhoto(
  ctx: SupabaseRepoContext,
  supabase: SupabaseServerClient,
  groupId: string,
  userId: string,
  role: "owner" | "member",
  photoId: string,
): Promise<LunchPhoto | null> {
  const admin = ctx.getAdminClient();
  const { data: existing, error } = await admin
    .from("lunch_photos")
    .select(`${LUNCH_PHOTO_SELECT_COLUMNS}, deleted_at`)
    .eq("id", photoId)
    .maybeSingle();

  if (error) {
    throw mapRpcError(error);
  }
  if (!existing) {
    return null;
  }

  const typed = existing as unknown as DbPhotoRow & { deleted_at?: string | null };
  if (typed.group_id !== groupId || typed.uploaded_by !== userId) {
    throw new AppError(
      "PHOTO_ALREADY_EXISTS",
      "Mã ảnh này đã được sử dụng trong hệ thống.",
      409,
    );
  }
  if (typed.deleted_at) {
    throw new AppError(
      "PHOTO_ALREADY_DELETED",
      "Ảnh này đã bị xóa trước đó.",
      409,
    );
  }

  const profileMap = await ctx.fetchProfileMetaMap([userId], userId);
  const signed = await signR2Photos(supabase, [typed], profileMap, userId, role === "owner");
  return signed[0];
}

export async function createDirectPhotoUploadTicket(
  ctx: SupabaseRepoContext,
  groupId: string,
  input: CreatePhotoUploadTicketInput,
): Promise<DirectPhotoUploadTicket> {
  const { supabase, userId } = await ctx.requireMemberRole(groupId);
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

  await assertGroupAcceptsPhotos(supabase, groupId);

  const photoId = crypto.randomUUID();
  const objectKey = buildPostPhotoObjectKey(groupId, photoId);
  const thumbKey = hasThumb ? buildPostThumbObjectKey(groupId, photoId) : null;
  const expiresIn = 120;

  const admin = ctx.getAdminClient();
  const pendingExpiresAt = new Date(Date.now() + PENDING_TICKET_TTL_MS).toISOString();
  const pendingInsert = admin.from("pending_photo_uploads").insert({
    photo_id: photoId,
    group_id: groupId,
    uploaded_by: userId,
    object_key: objectKey,
    thumb_key: thumbKey,
    expected_size_bytes: Math.round(input.sizeBytes),
    expected_thumb_size_bytes: hasThumb ? Math.round(input.thumbSizeBytes!) : null,
    status: "pending",
    expires_at: pendingExpiresAt,
  });

  const [uploadUrl, thumbUploadUrl, pendingRes] = await Promise.all([
    createPresignedR2PutUrl(objectKey, "image/jpeg", expiresIn),
    thumbKey ? createPresignedR2PutUrl(thumbKey, "image/jpeg", expiresIn) : Promise.resolve(null),
    pendingInsert,
  ]);

  if (pendingRes.error && !isMissingTableOrColumnError(pendingRes.error)) {
    console.error("[PENDING_PHOTO_TICKET_INSERT_ERROR]", pendingRes.error);
  }

  return {
    photoId,
    objectKey,
    thumbKey,
    uploadUrl,
    thumbUploadUrl,
    expiresIn,
  };
}

export async function abortDirectPhotoUploadTicket(
  ctx: SupabaseRepoContext,
  groupId: string,
  photoId: string,
): Promise<void> {
  const { userId } = await ctx.requireMemberRole(groupId);
  if (!UUID_RE.test(photoId)) {
    throw new AppError("INVALID_PHOTO_ID", "Mã ảnh không hợp lệ.", 400);
  }

  const admin = ctx.getAdminClient();
  // Tuyệt đối không xóa nếu photoId đã tồn tại trong lunch_photos
  const { data: committedPhoto, error: photoCheckErr } = await admin
    .from("lunch_photos")
    .select("id")
    .eq("id", photoId)
    .maybeSingle();

  if (photoCheckErr) {
    throw mapRpcError(photoCheckErr);
  }
  if (committedPhoto) {
    return;
  }

  const { data: ticketRow, error: ticketErr } = await admin
    .from("pending_photo_uploads")
    .select("photo_id, group_id, uploaded_by, object_key, thumb_key, status")
    .eq("photo_id", photoId)
    .maybeSingle();

  if (ticketErr) {
    if (isMissingTableOrColumnError(ticketErr)) {
      return;
    }
    throw mapRpcError(ticketErr);
  }
  if (!ticketRow) {
    return;
  }

  const ticket = ticketRow as {
    photo_id: string;
    group_id: string;
    uploaded_by: string;
    object_key: string;
    thumb_key: string | null;
    status: string;
  };
  if (ticket.group_id !== groupId || ticket.uploaded_by !== userId) {
    throw new AppError("FORBIDDEN", "Bạn không có quyền hủy phiên tải ảnh này.", 403);
  }
  if (ticket.status === "committed") {
    return;
  }

  await admin
    .from("pending_photo_uploads")
    .update({ status: "aborted" })
    .eq("photo_id", photoId)
    .eq("status", "pending");

  const cleanupKeys = [ticket.object_key, ticket.thumb_key ?? ""].filter(Boolean);
  scheduleQueueCleanup(ctx, cleanupKeys, "aborted_direct_upload");
}

export async function commitDirectLunchPhoto(
  ctx: SupabaseRepoContext,
  groupId: string,
  input: CommitDirectPhotoInput,
): Promise<LunchPhoto> {
  const { supabase, userId, role } = await ctx.requireMemberRole(groupId);
  const { caption, locationLabel } = normalizePhotoMetadata(input);

  if (!UUID_RE.test(input.photoId)) {
    throw new AppError("INVALID_PHOTO_ID", "Mã ảnh tải lên không hợp lệ.", 400);
  }
  const expectedKey = buildPostPhotoObjectKey(groupId, input.photoId);
  if (input.objectKey !== expectedKey) {
    throw new AppError("INVALID_STORAGE_KEY", "Đường dẫn lưu trữ ảnh không khớp.", 400);
  }

  const expectedThumbKey = input.thumbKey
    ? buildPostThumbObjectKey(groupId, input.photoId)
    : null;
  if (input.thumbKey && input.thumbKey !== expectedThumbKey) {
    throw new AppError("INVALID_STORAGE_KEY", "Đường dẫn ảnh thu nhỏ không khớp.", 400);
  }

  // 1. Idempotency check TRƯỚC KHI động đến R2 — tuyệt đối không xóa object của bản ghi đã commit
  const alreadyCommitted = await resolveIdempotentExistingPhoto(
    ctx,
    supabase,
    groupId,
    userId,
    role,
    input.photoId,
  );
  const admin = ctx.getAdminClient();
  if (alreadyCommitted) {
    void admin
      .from("pending_photo_uploads")
      .update({ status: "committed", committed_at: new Date().toISOString() })
      .eq("photo_id", input.photoId)
      .then(undefined, () => {});
    return alreadyCommitted;
  }

  const { visibility } = await assertGroupAcceptsPhotos(supabase, groupId);

  // 2. Xác minh ticket nếu bảng pending_photo_uploads tồn tại
  let ticketThumbKey: string | null = null;
  const { data: ticketRow, error: ticketErr } = await admin
    .from("pending_photo_uploads")
    .select("photo_id, group_id, uploaded_by, object_key, thumb_key, status")
    .eq("photo_id", input.photoId)
    .maybeSingle();

  if (ticketErr && !isMissingTableOrColumnError(ticketErr)) {
    throw mapRpcError(ticketErr);
  }
  if (ticketRow) {
    const ticket = ticketRow as {
      group_id: string;
      uploaded_by: string;
      object_key: string;
      thumb_key: string | null;
      status: string;
    };
    if (
      ticket.group_id !== groupId ||
      ticket.uploaded_by !== userId ||
      ticket.object_key !== expectedKey
    ) {
      throw new AppError("FORBIDDEN", "Phiên tải ảnh không hợp lệ hoặc không thuộc về bạn.", 403);
    }
    if (ticket.status === "aborted") {
      throw new AppError("UPLOAD_ABORTED", "Phiên tải ảnh này đã bị hủy. Vui lòng thử lại.", 409);
    }
    ticketThumbKey = ticket.thumb_key ?? null;
  }

  // 3. Xác minh kích thước & magic bytes thực tế trên R2
  const [headFull, headThumb, fullHeaderBytes, thumbHeaderBytes] = await Promise.all([
    headObjectFromR2(expectedKey),
    expectedThumbKey ? headObjectFromR2(expectedThumbKey) : Promise.resolve(null),
    readR2ObjectHeadBytes(expectedKey, 32),
    expectedThumbKey ? readR2ObjectHeadBytes(expectedThumbKey, 32) : Promise.resolve(null),
  ]);

  const detectedFullMime = fullHeaderBytes ? detectImageMime(fullHeaderBytes) : null;
  if (
    !headFull ||
    headFull.contentLength <= 0 ||
    headFull.contentLength > MAX_PHOTO_BYTES ||
    !detectedFullMime
  ) {
    // Chỉ dọn khi chắc chắn chưa có bản ghi lunch_photos sử dụng key này
    const keysToClean = [expectedKey];
    if (expectedThumbKey) keysToClean.push(expectedThumbKey);
    if (ticketThumbKey && ticketThumbKey !== expectedThumbKey) keysToClean.push(ticketThumbKey);
    scheduleQueueCleanup(ctx, keysToClean, "invalid_direct_upload");

    if (!headFull || headFull.contentLength <= 0) {
      throw new AppError("INVALID_IMAGE", "Không tìm thấy tệp ảnh đã tải lên R2.", 400);
    }
    if (headFull.contentLength > MAX_PHOTO_BYTES) {
      throw new AppError("INVALID_IMAGE", "Ảnh tải lên R2 vượt quá giới hạn 5 MB.", 400);
    }
    throw new AppError(
      "INVALID_IMAGE",
      "Định dạng ảnh không hợp lệ. Chỉ hỗ trợ JPG, PNG hoặc WebP.",
      400,
    );
  }

  const detectedThumbMime = thumbHeaderBytes ? detectImageMime(thumbHeaderBytes) : null;
  const validThumbKey =
    expectedThumbKey &&
    headThumb &&
    headThumb.contentLength > 0 &&
    headThumb.contentLength <= MAX_THUMB_BYTES &&
    Boolean(detectedThumbMime)
      ? expectedThumbKey
      : null;

  if (expectedThumbKey && !validThumbKey) {
    scheduleQueueCleanup(ctx, [expectedThumbKey], "invalid_direct_thumb");
  } else if (!expectedThumbKey && ticketThumbKey) {
    // Client upload full thành công nhưng thumb lỗi và commit không kèm thumbKey
    scheduleQueueCleanup(ctx, [ticketThumbKey], "skipped_failed_thumb");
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
      poll_id: null,
      uploaded_by: userId,
      storage_path: expectedKey,
      caption,
      location_label: locationLabel,
      location_lat: input.locationLat ?? null,
      location_lng: input.locationLng ?? null,
      mime_type: detectedFullMime,
      size_bytes: headFull.contentLength,
      width: cleanWidth,
      height: cleanHeight,
    },
    validThumbKey,
  );

  if (insertErr || !row) {
    // Race condition 2 request commit cùng lúc -> Postgres 23505: KHÔNG xóa R2!
    if (insertErr?.code === "23505") {
      const winner = await resolveIdempotentExistingPhoto(
        ctx,
        supabase,
        groupId,
        userId,
        role,
        input.photoId,
      );
      if (winner) return winner;
      throw new AppError(
        "PHOTO_ALREADY_EXISTS",
        "Mã ảnh này đã tồn tại trong hệ thống.",
        409,
      );
    }

    const keysToClean = [expectedKey];
    if (validThumbKey) keysToClean.push(validThumbKey);
    scheduleQueueCleanup(ctx, keysToClean, "commit_insert_failed");
    throw mapRpcError(insertErr ?? {});
  }

  if (droppedThumb && validThumbKey) {
    scheduleQueueCleanup(ctx, [validThumbKey], "thumb_column_missing");
  }

  // Đánh dấu ticket committed (best effort)
  if (!ticketErr) {
    void admin
      .from("pending_photo_uploads")
      .update({ status: "committed", committed_at: new Date().toISOString() })
      .eq("photo_id", input.photoId)
      .then(undefined, () => {});
  }

  const profileMap = await ctx.fetchProfileMetaMap([userId], userId);
  const [signed] = await Promise.all([
    signR2Photos(supabase, [row], profileMap, userId, role === "owner", []),
    invalidatePublicCaches({ lobby: true, feed: visibility === "public" }),
  ]);
  return signed[0];
}

export async function uploadLunchPhoto(
  ctx: SupabaseRepoContext,
  groupId: string,
  input: UploadPhotoInput,
): Promise<LunchPhoto> {
  const { supabase, userId, role } = await ctx.requireMemberRole(groupId);
  const { caption, locationLabel } = normalizePhotoMetadata(input);

  const { visibility } = await assertGroupAcceptsPhotos(supabase, groupId);

  const [sanitized, sanitizedThumb] = await Promise.all([
    sanitizeAndCompressImage(input.fileBuffer),
    input.thumbBuffer && input.thumbBuffer.length > 0
      ? sanitizeThumbnailImage(input.thumbBuffer).catch(() => null)
      : Promise.resolve(null),
  ]);

  const photoId = crypto.randomUUID();
  const objectKey = buildPostPhotoObjectKey(groupId, photoId);
  const thumbKey = sanitizedThumb ? buildPostThumbObjectKey(groupId, photoId) : null;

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
      poll_id: null,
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
    const cleanupKeys = [objectKey];
    if (thumbKey) cleanupKeys.push(thumbKey);
    await Promise.all([
      deleteObjectFromR2(objectKey).catch(() => {
        scheduleQueueCleanup(ctx, [objectKey], "multipart_insert_failed");
      }),
      thumbKey
        ? deleteObjectFromR2(thumbKey).catch(() => {
            scheduleQueueCleanup(ctx, [thumbKey], "multipart_insert_failed");
          })
        : Promise.resolve(),
    ]);
    throw mapRpcError(insertErr ?? {});
  }

  if (droppedThumb && thumbKey) {
    scheduleQueueCleanup(ctx, [thumbKey], "thumb_column_missing");
  }

  const profileMap = await ctx.fetchProfileMetaMap([userId], userId);
  const [signed] = await Promise.all([
    signR2Photos(supabase, [row], profileMap, userId, role === "owner", []),
    invalidatePublicCaches({ lobby: true, feed: visibility === "public" }),
  ]);
  return signed[0];
}

export async function refreshPhotoSignedUrl(
  ctx: SupabaseRepoContext,
  groupId: string,
  photoId: string,
): Promise<string> {
  const { supabase } = await ctx.requireMemberRole(groupId);
  const { data: row, error } = await supabase
    .from("lunch_photos")
    .select("storage_path")
    .eq("id", photoId)
    .eq("group_id", groupId)
    .is("deleted_at", null)
    .maybeSingle();

  if (error) throw mapRpcError(error);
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
  const { supabase, userId, role } = await ctx.requireMemberRole(groupId);
  const [{ data: row, error: fetchErr }, { data: groupRow }] = await Promise.all([
    supabase
      .from("lunch_photos")
      .select("id, uploaded_by")
      .eq("id", photoId)
      .eq("group_id", groupId)
      .is("deleted_at", null)
      .maybeSingle(),
    supabase.from("groups").select("visibility").eq("id", groupId).maybeSingle(),
  ]);

  if (fetchErr) throw mapRpcError(fetchErr);
  if (!row) {
    throw new AppError("PHOTO_NOT_FOUND", "Không tìm thấy ảnh này.", 404);
  }

  if (role !== "owner" && row.uploaded_by !== userId) {
    throw new AppError("FORBIDDEN", "Bạn không có quyền xóa ảnh này.", 403);
  }

  const admin = ctx.getAdminClient();
  const { error } = await admin
    .from("lunch_photos")
    .update({
      deleted_at: new Date().toISOString(),
      deleted_by: userId,
    })
    .eq("id", photoId)
    .eq("group_id", groupId)
    .is("deleted_at", null);
  if (error) throw mapRpcError(error);

  const isPublic = (groupRow as { visibility?: string } | null)?.visibility !== "private";
  await invalidatePublicCaches({ lobby: true, feed: isPublic });
  runInBackground(() =>
    broadcastRoomSyncEvent(groupId, { kind: "photo_deleted", photoId }),
  );
}

export async function togglePhotoLike(
  ctx: SupabaseRepoContext,
  groupId: string,
  photoId: string,
): Promise<{ liked: boolean; likeCount: number }> {
  const { supabase, userId } = await ctx.requireMemberRole(groupId);

  const { data: groupData, error: groupErr } = await supabase
    .from("groups")
    .select("id, visibility")
    .eq("id", groupId)
    .is("deleted_at", null)
    .maybeSingle();

  if (groupErr) throw mapRpcError(groupErr);
  if (!groupData) {
    throw new AppError("GROUP_NOT_FOUND", "Không tìm thấy phòng này.", 404);
  }

  const { data: photoRow, error: photoErr } = await supabase
    .from("lunch_photos")
    .select("id")
    .eq("id", photoId)
    .eq("group_id", groupId)
    .is("deleted_at", null)
    .maybeSingle();
  if (photoErr) throw mapRpcError(photoErr);
  if (!photoRow) {
    throw new AppError("PHOTO_NOT_FOUND", "Không tìm thấy ảnh này trong phòng.", 404);
  }

  const { data: existing, error: existingErr } = await supabase
    .from("photo_likes")
    .select("id")
    .eq("photo_id", photoId)
    .eq("user_id", userId)
    .maybeSingle();
  if (existingErr) throw mapRpcError(existingErr);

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
    if (error) {
      if (error.code === "23505") {
        liked = true;
      } else {
        throw mapRpcError(error);
      }
    } else {
      liked = true;
    }
  }

  const isPublic = (groupData as { visibility?: string }).visibility !== "private";
  const [{ count }] = await Promise.all([
    supabase
      .from("photo_likes")
      .select("id", { count: "exact", head: true })
      .eq("photo_id", photoId),
    invalidatePublicCaches({ lobby: true, feed: isPublic }),
  ]);

  const likeCount = count ?? 0;
  runInBackground(() =>
    broadcastRoomSyncEvent(groupId, { kind: "photo_like_changed", photoId, likeCount }),
  );
  return { liked, likeCount };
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

export async function listRoomCommentsPage(
  ctx: SupabaseRepoContext,
  groupId: string,
  options: RoomCommentsPageOptions = {},
): Promise<PaginatedResult<RoomComment>> {
  const { supabase, userId, role } = await ctx.requireMemberRole(groupId);
  const limit = clampPageLimit(options.limit, 20, 50);
  const before = decodeTimeIdCursor(options.before);

  let query = supabase
    .from("room_comments")
    .select(ROOM_COMMENT_SELECT_COLUMNS)
    .eq("group_id", groupId)
    .is("deleted_at", null);
  if (before) {
    query = query.or(buildKeysetCursorFilter(before));
  }

  const [{ data, error }, countRes] = await Promise.all([
    query
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(limit + 1),
    !before
      ? supabase
          .from("room_comments")
          .select("id", { count: "exact", head: true })
          .eq("group_id", groupId)
          .is("deleted_at", null)
      : Promise.resolve({ count: null, error: null }),
  ]);

  if (error) throw mapRpcError(error);

  const rawRows = (data ?? []) as DbCommentRow[];
  const hasMore = rawRows.length > limit;
  const descRows = hasMore ? rawRows.slice(0, limit) : rawRows;
  const ascRows = [...descRows].reverse();
  const oldestRow = ascRows[0];
  const nextCursor =
    hasMore && oldestRow ? encodeTimeIdCursor(oldestRow.created_at, oldestRow.id) : null;
  const totalCount =
    !before && !countRes.error && typeof countRes.count === "number"
      ? countRes.count
      : undefined;

  if (ascRows.length === 0) {
    return {
      items: [],
      nextCursor: null,
      hasMore: false,
      ...(totalCount !== undefined ? { totalCount } : {}),
    };
  }

  const profileMap = await ctx.fetchProfileMetaMap(
    ascRows.map((r) => r.user_id),
    userId,
  );
  const items = ascRows.map((c) => mapRoomCommentRow(c, profileMap, userId, role));
  return {
    items,
    nextCursor,
    hasMore,
    ...(totalCount !== undefined ? { totalCount } : {}),
  };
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

  const { data: groupData, error: groupErr } = await supabase
    .from("groups")
    .select("id")
    .eq("id", groupId)
    .is("deleted_at", null)
    .maybeSingle();

  if (groupErr) throw mapRpcError(groupErr);
  if (!groupData) {
    throw new AppError("GROUP_NOT_FOUND", "Không tìm thấy phòng này.", 404);
  }

  const { data, error } = await supabase
    .from("room_comments")
    .insert({
      group_id: groupId,
      user_id: userId,
      content: trimmed,
    })
    .select(ROOM_COMMENT_SELECT_COLUMNS)
    .single();

  if (error) throw mapRpcError(error);
  const row = data as DbCommentRow;
  const [profileMap] = await Promise.all([
    ctx.fetchProfileMetaMap([userId], userId),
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
  const { supabase, userId, role } = await ctx.requireMemberRole(groupId);
  const { data: row, error: fetchErr } = await supabase
    .from("room_comments")
    .select("id, user_id")
    .eq("id", commentId)
    .eq("group_id", groupId)
    .is("deleted_at", null)
    .maybeSingle();

  if (fetchErr) throw mapRpcError(fetchErr);
  if (!row) {
    throw new AppError("COMMENT_NOT_FOUND", "Không tìm thấy bình luận này.", 404);
  }

  if (role !== "owner" && row.user_id !== userId) {
    throw new AppError("FORBIDDEN", "Bạn không có quyền xóa bình luận này.", 403);
  }

  const admin = ctx.getAdminClient();
  const { error } = await admin
    .from("room_comments")
    .update({
      deleted_at: new Date().toISOString(),
      deleted_by: userId,
    })
    .eq("id", commentId)
    .eq("group_id", groupId)
    .is("deleted_at", null);
  if (error) throw mapRpcError(error);
  await invalidatePublicCaches({ lobby: true });
  runInBackground(() =>
    broadcastRoomSyncEvent(groupId, { kind: "comment_deleted", commentId }),
  );
}

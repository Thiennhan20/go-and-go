import crypto from "node:crypto";
import { sanitizeAndCompressImage } from "../../domain/image-sanitizer";
import { buildGoogleMapsPlaceUrl } from "../../domain/places-categories";
import { isRoomExpired } from "../../domain/session-types";
import type { LunchPhoto, MealAlbumGroup, RoomComment } from "../../domain/types";
import {
  buildPostPhotoObjectKey,
  createPresignedR2Url,
  deleteObjectFromR2,
  uploadBufferToR2,
} from "../../storage/r2";
import { AppError, type UploadPhotoInput } from "../repository";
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
      const signedUrl = await createPresignedR2Url(r.storage_path, POST_PHOTO_URL_TTL);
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

export async function uploadLunchPhoto(
  ctx: SupabaseRepoContext,
  groupId: string,
  pollId: string,
  input: UploadPhotoInput,
): Promise<LunchPhoto> {
  const { supabase, userId, role } = await ctx.requireMemberRole(groupId);
  const caption = input.caption?.trim() || null;
  if (caption && caption.length > 140) {
    throw new AppError("INVALID_CAPTION", "Chú thích tối đa 140 ký tự.", 400);
  }
  const locationLabel = input.locationLabel?.trim() || null;
  if (locationLabel && locationLabel.length > 160) {
    throw new AppError("INVALID_LOCATION", "Tên địa điểm tối đa 160 ký tự.", 400);
  }

  const { data: pollData } = await supabase
    .from("daily_polls")
    .select("*")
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

  const sanitized = await sanitizeAndCompressImage(input.fileBuffer);
  const photoId = crypto.randomUUID();
  const objectKey = buildPostPhotoObjectKey(groupId, pollId, photoId);

  await uploadBufferToR2(objectKey, sanitized.buffer, sanitized.mimeType);

  const { data: row, error: insertErr } = await supabase
    .from("lunch_photos")
    .insert({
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
    })
    .select("*")
    .single();

  if (insertErr) {
    await deleteObjectFromR2(objectKey).catch(() => {});
    throw mapRpcError(insertErr);
  }

  const profileMap = await ctx.fetchProfileMetaMap(supabase, [userId]);
  const signed = await signR2Photos(
    supabase,
    [row as DbPhotoRow],
    profileMap,
    userId,
    role === "owner",
  );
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
    .select("id, storage_path")
    .eq("id", photoId)
    .eq("group_id", groupId)
    .maybeSingle();

  if (!row) {
    throw new AppError("PHOTO_NOT_FOUND", "Không tìm thấy ảnh này.", 404);
  }

  const { error } = await supabase
    .from("lunch_photos")
    .delete()
    .eq("id", photoId)
    .eq("group_id", groupId);
  if (error) throw mapRpcError(error);

  await deleteObjectFromR2(row.storage_path).catch(() => {});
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

  const { count } = await supabase
    .from("photo_likes")
    .select("*", { count: "exact", head: true })
    .eq("photo_id", photoId);

  return { liked, likeCount: count ?? 0 };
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

  return rows.map((c) => {
    const meta = profileMap.get(c.user_id);
    return {
      id: c.id,
      groupId: c.group_id,
      userId: c.user_id,
      authorName: meta?.name || "Thành viên",
      authorAvatarUrl: meta?.avatarUrl ?? null,
      content: c.content,
      createdAt: c.created_at,
      canDelete: role === "owner" || c.user_id === userId,
    };
  });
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
  const profileMap = await ctx.fetchProfileMetaMap(supabase, [userId]);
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
}


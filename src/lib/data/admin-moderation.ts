import { AppError } from "@/lib/data/repository";
import { POST_PHOTO_URL_TTL } from "@/lib/data/supabase/mappers";
import {
  buildKeysetCursorFilter,
  clampPageLimit,
  decodeTimeIdCursor,
  encodeTimeIdCursor,
  sanitizeSearchToken,
} from "@/lib/domain/pagination";
import type { PaginatedResult } from "@/lib/domain/types";
import { invalidatePublicCaches } from "@/lib/redis/app-cache";
import { type AdminSession, recordAdminAuditLog } from "@/lib/security/admin-auth";
import { runInBackground } from "@/lib/server/background";
import {
  createPresignedR2Url,
  deleteObjectsFromR2InBatches,
} from "@/lib/storage/r2";
import type { createSupabaseAdminClient } from "@/lib/supabase/admin";

type AdminClient = ReturnType<typeof createSupabaseAdminClient>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface AdminModerationPhotoItem {
  id: string;
  groupId: string;
  groupName: string;
  uploadedBy: string;
  uploadedByName: string;
  uploadedByEmail: string;
  caption: string | null;
  locationLabel: string | null;
  sizeBytes: number;
  likeCount: number;
  signedUrl: string;
  thumbnailUrl: string;
  createdAt: string;
}

export interface AdminModerationCommentItem {
  id: string;
  groupId: string;
  groupName: string;
  userId: string;
  authorName: string;
  authorEmail: string;
  content: string;
  createdAt: string;
}

export async function listAdminPhotos(
  adminClient: AdminClient,
  options: {
    q?: string | null;
    groupId?: string | null;
    userId?: string | null;
    cursor?: string | null;
    limit?: number;
  } = {},
): Promise<PaginatedResult<AdminModerationPhotoItem>> {
  const limit = clampPageLimit(options.limit, 24, 48);
  let query = adminClient
    .from("lunch_photos")
    .select(
      "id, group_id, uploaded_by, caption, location_label, size_bytes, storage_path, thumbnail_storage_path, created_at, photo_likes(user_id)",
    );

  if (options.groupId && UUID_RE.test(options.groupId)) {
    query = query.eq("group_id", options.groupId);
  }
  if (options.userId && UUID_RE.test(options.userId)) {
    query = query.eq("uploaded_by", options.userId);
  }

  const token = options.q ? sanitizeSearchToken(options.q) : "";
  if (token) {
    query = query.or(`caption.ilike.%${token}%,location_label.ilike.%${token}%`);
  }

  const cursor = decodeTimeIdCursor(options.cursor);
  if (cursor) {
    query = query.or(buildKeysetCursorFilter(cursor));
  }

  const { data, error } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit + 1);

  if (error) {
    throw new AppError("ADMIN_PHOTOS_QUERY_FAILED", "Không thể tải danh sách ảnh.", 500);
  }

  const rawRows = (data ?? []) as Array<{
    id: string;
    group_id: string;
    uploaded_by: string;
    caption: string | null;
    location_label: string | null;
    size_bytes: number;
    storage_path: string;
    thumbnail_storage_path: string | null;
    created_at: string;
    photo_likes?: Array<{ user_id: string }> | null;
  }>;

  const hasMore = rawRows.length > limit;
  const pageRows = hasMore ? rawRows.slice(0, limit) : rawRows;
  const lastRow = pageRows[pageRows.length - 1];
  const nextCursor =
    hasMore && lastRow ? encodeTimeIdCursor(lastRow.created_at, lastRow.id) : null;

  if (pageRows.length === 0) {
    return { items: [], nextCursor: null, hasMore: false };
  }

  const groupIds = Array.from(new Set(pageRows.map((p) => p.group_id)));
  const userIds = Array.from(new Set(pageRows.map((p) => p.uploaded_by)));

  const [{ data: groupRows }, { data: profileRows }, urls] = await Promise.all([
    adminClient.from("groups").select("id, name").in("id", groupIds),
    adminClient.from("profiles").select("id, display_name, email").in("id", userIds),
    Promise.all(
      pageRows.map(async (p) => {
        const [signedUrl, thumbUrl] = await Promise.all([
          createPresignedR2Url(p.storage_path, POST_PHOTO_URL_TTL).catch(() => ""),
          p.thumbnail_storage_path
            ? createPresignedR2Url(p.thumbnail_storage_path, POST_PHOTO_URL_TTL).catch(() => "")
            : Promise.resolve(""),
        ]);
        return { signedUrl, thumbnailUrl: thumbUrl || signedUrl };
      }),
    ),
  ]);

  const groupMap = new Map(
    ((groupRows ?? []) as Array<{ id: string; name: string }>).map((g) => [g.id, g.name]),
  );
  const profileMap = new Map(
    (
      (profileRows ?? []) as Array<{ id: string; display_name: string | null; email: string | null }>
    ).map((u) => [u.id, u]),
  );

  const items: AdminModerationPhotoItem[] = pageRows.map((p, idx) => {
    const u = profileMap.get(p.uploaded_by);
    return {
      id: p.id,
      groupId: p.group_id,
      groupName: groupMap.get(p.group_id) || "Phòng đã xóa",
      uploadedBy: p.uploaded_by,
      uploadedByName: u?.display_name?.trim() || "Thành viên",
      uploadedByEmail: u?.email?.trim() || "",
      caption: p.caption,
      locationLabel: p.location_label,
      sizeBytes: p.size_bytes,
      likeCount: Array.isArray(p.photo_likes) ? p.photo_likes.length : 0,
      signedUrl: urls[idx]?.signedUrl ?? "",
      thumbnailUrl: urls[idx]?.thumbnailUrl ?? "",
      createdAt: p.created_at,
    };
  });

  return { items, nextCursor, hasMore };
}

export async function deleteAdminPhotos(
  adminClient: AdminClient,
  actor: AdminSession,
  photoIds: string[],
  req?: Request,
): Promise<{ deletedCount: number; mediaCount: number }> {
  const uniqueIds = Array.from(new Set(photoIds.filter((id) => UUID_RE.test(id)))).slice(0, 60);
  if (uniqueIds.length === 0) {
    throw new AppError("INVALID_PHOTO_IDS", "Vui lòng chọn ít nhất một ảnh hợp lệ.", 400);
  }

  const { data: rows, error: findErr } = await adminClient
    .from("lunch_photos")
    .select("id, storage_path, thumbnail_storage_path")
    .in("id", uniqueIds);

  if (findErr) {
    throw new AppError("ADMIN_PHOTO_DELETE_FAILED", "Không thể truy vấn ảnh cần xóa.", 500);
  }

  const found = (rows ?? []) as Array<{
    id: string;
    storage_path: string | null;
    thumbnail_storage_path: string | null;
  }>;
  if (found.length === 0) {
    return { deletedCount: 0, mediaCount: 0 };
  }

  const foundIds = found.map((r) => r.id);
  const { error: delErr } = await adminClient.from("lunch_photos").delete().in("id", foundIds);
  if (delErr) {
    throw new AppError("ADMIN_PHOTO_DELETE_FAILED", "Không thể xóa ảnh.", 500);
  }

  const keys: string[] = [];
  for (const r of found) {
    if (r.storage_path) keys.push(r.storage_path);
    if (r.thumbnail_storage_path) keys.push(r.thumbnail_storage_path);
  }
  if (keys.length > 0) {
    runInBackground(() => deleteObjectsFromR2InBatches(keys, 10));
  }

  await Promise.all([
    invalidatePublicCaches({ lobby: true, feed: true }),
    recordAdminAuditLog(adminClient, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: foundIds.length === 1 ? "photo.delete" : "photo.bulk_delete",
      targetType: "photo",
      targetId: foundIds.length === 1 ? foundIds[0] : null,
      metadata: { deletedCount: foundIds.length, photoIds: foundIds, r2KeysQueued: keys.length },
      req,
    }),
  ]);

  return { deletedCount: foundIds.length, mediaCount: keys.length };
}

export async function listAdminComments(
  adminClient: AdminClient,
  options: {
    q?: string | null;
    groupId?: string | null;
    userId?: string | null;
    cursor?: string | null;
    limit?: number;
  } = {},
): Promise<PaginatedResult<AdminModerationCommentItem>> {
  const limit = clampPageLimit(options.limit, 30, 60);
  let query = adminClient
    .from("room_comments")
    .select("id, group_id, user_id, content, created_at");

  if (options.groupId && UUID_RE.test(options.groupId)) {
    query = query.eq("group_id", options.groupId);
  }
  if (options.userId && UUID_RE.test(options.userId)) {
    query = query.eq("user_id", options.userId);
  }

  const token = options.q ? sanitizeSearchToken(options.q) : "";
  if (token) {
    query = query.ilike("content", `%${token}%`);
  }

  const cursor = decodeTimeIdCursor(options.cursor);
  if (cursor) {
    query = query.or(buildKeysetCursorFilter(cursor));
  }

  const { data, error } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit + 1);

  if (error) {
    throw new AppError("ADMIN_COMMENTS_QUERY_FAILED", "Không thể tải danh sách bình luận.", 500);
  }

  const rawRows = (data ?? []) as Array<{
    id: string;
    group_id: string;
    user_id: string;
    content: string;
    created_at: string;
  }>;

  const hasMore = rawRows.length > limit;
  const pageRows = hasMore ? rawRows.slice(0, limit) : rawRows;
  const lastRow = pageRows[pageRows.length - 1];
  const nextCursor =
    hasMore && lastRow ? encodeTimeIdCursor(lastRow.created_at, lastRow.id) : null;

  if (pageRows.length === 0) {
    return { items: [], nextCursor: null, hasMore: false };
  }

  const groupIds = Array.from(new Set(pageRows.map((c) => c.group_id)));
  const userIds = Array.from(new Set(pageRows.map((c) => c.user_id)));

  const [{ data: groupRows }, { data: profileRows }] = await Promise.all([
    adminClient.from("groups").select("id, name").in("id", groupIds),
    adminClient.from("profiles").select("id, display_name, email").in("id", userIds),
  ]);

  const groupMap = new Map(
    ((groupRows ?? []) as Array<{ id: string; name: string }>).map((g) => [g.id, g.name]),
  );
  const profileMap = new Map(
    (
      (profileRows ?? []) as Array<{ id: string; display_name: string | null; email: string | null }>
    ).map((u) => [u.id, u]),
  );

  const items: AdminModerationCommentItem[] = pageRows.map((c) => {
    const u = profileMap.get(c.user_id);
    return {
      id: c.id,
      groupId: c.group_id,
      groupName: groupMap.get(c.group_id) || "Phòng đã xóa",
      userId: c.user_id,
      authorName: u?.display_name?.trim() || "Thành viên",
      authorEmail: u?.email?.trim() || "",
      content: c.content,
      createdAt: c.created_at,
    };
  });

  return { items, nextCursor, hasMore };
}

export async function deleteAdminComments(
  adminClient: AdminClient,
  actor: AdminSession,
  commentIds: string[],
  req?: Request,
): Promise<{ deletedCount: number }> {
  const uniqueIds = Array.from(new Set(commentIds.filter((id) => UUID_RE.test(id)))).slice(0, 80);
  if (uniqueIds.length === 0) {
    throw new AppError("INVALID_COMMENT_IDS", "Vui lòng chọn ít nhất một bình luận hợp lệ.", 400);
  }

  const { data: deletedRows, error } = await adminClient
    .from("room_comments")
    .delete()
    .in("id", uniqueIds)
    .select("id");

  if (error) {
    throw new AppError("ADMIN_COMMENT_DELETE_FAILED", "Không thể xóa bình luận.", 500);
  }

  const deletedIds = ((deletedRows ?? []) as Array<{ id: string }>).map((r) => r.id);
  if (deletedIds.length === 0) {
    return { deletedCount: 0 };
  }

  await Promise.all([
    invalidatePublicCaches({ lobby: true }),
    recordAdminAuditLog(adminClient, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: deletedIds.length === 1 ? "comment.delete" : "comment.bulk_delete",
      targetType: "comment",
      targetId: deletedIds.length === 1 ? deletedIds[0] : null,
      metadata: { deletedCount: deletedIds.length, commentIds: deletedIds },
      req,
    }),
  ]);

  return { deletedCount: deletedIds.length };
}


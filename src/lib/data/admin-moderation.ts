import { AppError } from "@/lib/data/repository";
import { POST_PHOTO_URL_TTL } from "@/lib/data/supabase/mappers";
import { isVideoMime, type MediaKind } from "@/lib/domain/media";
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
  enqueueR2CleanupKeys,
  processR2CleanupQueue,
} from "@/lib/storage/r2-cleanup-queue";
import { createPresignedR2Url } from "@/lib/storage/r2";
import { broadcastRoomSyncEvent } from "@/lib/supabase/realtime-broadcast";
import type { createSupabaseAdminClient } from "@/lib/supabase/admin";

type AdminClient = ReturnType<typeof createSupabaseAdminClient>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type AdminModerationStatusFilter = "active" | "deleted" | "all";

export interface AdminModerationPhotoItem {
  id: string;
  groupId: string;
  groupName: string;
  groupDeletedAt: string | null;
  isGroupDeleted: boolean;
  uploadedBy: string;
  uploadedByName: string;
  uploadedByEmail: string;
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
  deletedByName: string | null;
  isDeleted: boolean;
  createdAt: string;
}

export interface AdminModerationCommentItem {
  id: string;
  groupId: string;
  groupName: string;
  groupDeletedAt: string | null;
  isGroupDeleted: boolean;
  userId: string;
  authorName: string;
  authorEmail: string;
  content: string;
  deletedAt: string | null;
  deletedBy: string | null;
  deletedByName: string | null;
  isDeleted: boolean;
  createdAt: string;
}

function assertSuperAdminForHardDelete(actor: AdminSession) {
  if (actor.role !== "super_admin") {
    throw new AppError(
      "FORBIDDEN_SUPER_ADMIN_ONLY",
      "Chỉ Super Admin mới được phép xóa vĩnh viễn dữ liệu và dọn R2.",
      403,
    );
  }
}

export async function listAdminPhotos(
  adminClient: AdminClient,
  options: {
    q?: string | null;
    groupId?: string | null;
    userId?: string | null;
    status?: AdminModerationStatusFilter;
    mediaType?: "all" | MediaKind;
    cursor?: string | null;
    limit?: number;
  } = {},
): Promise<PaginatedResult<AdminModerationPhotoItem>> {
  const limit = clampPageLimit(options.limit, 24, 48);
  const status: AdminModerationStatusFilter = options.status ?? "active";
  const mediaFilter = options.mediaType ?? "all";

  const runQuery = async (includeDuration: boolean) => {
    let query = adminClient
      .from("lunch_photos")
      .select(
        includeDuration
          ? "id, group_id, uploaded_by, caption, location_label, mime_type, duration_seconds, size_bytes, storage_path, thumbnail_storage_path, deleted_at, deleted_by, created_at, photo_likes(count)"
          : "id, group_id, uploaded_by, caption, location_label, mime_type, size_bytes, storage_path, thumbnail_storage_path, deleted_at, deleted_by, created_at, photo_likes(count)",
      );

    if (status === "active") {
      query = query.is("deleted_at", null);
    } else if (status === "deleted") {
      query = query.not("deleted_at", "is", null);
    }
    if (mediaFilter === "video") {
      query = query.ilike("mime_type", "video/%");
    } else if (mediaFilter === "image") {
      query = query.not("mime_type", "ilike", "video/%");
    }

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

    return query
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(limit + 1);
  };

  let { data, error } = await runQuery(true);
  if (error && (error.code === "42703" || /duration_seconds/i.test(error.message || ""))) {
    ({ data, error } = await runQuery(false));
  }

  if (error) {
    throw new AppError("ADMIN_PHOTOS_QUERY_FAILED", "Không thể tải danh sách ảnh.", 500);
  }

  const rawRows = (data ?? []) as unknown as Array<{
    id: string;
    group_id: string;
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

  const hasMore = rawRows.length > limit;
  const pageRows = hasMore ? rawRows.slice(0, limit) : rawRows;
  const lastRow = pageRows[pageRows.length - 1];
  const nextCursor =
    hasMore && lastRow ? encodeTimeIdCursor(lastRow.created_at, lastRow.id) : null;

  if (pageRows.length === 0) {
    return { items: [], nextCursor: null, hasMore: false };
  }

  const groupIds = Array.from(new Set(pageRows.map((p) => p.group_id)));
  const userIds = Array.from(
    new Set(
      [
        ...pageRows.map((p) => p.uploaded_by),
        ...pageRows.map((p) => p.deleted_by ?? ""),
      ].filter(Boolean),
    ),
  );

  const [{ data: groupRows }, { data: profileRows }, urls] = await Promise.all([
    adminClient.from("groups").select("id, name, deleted_at").in("id", groupIds),
    adminClient.from("profiles").select("id, display_name, email").in("id", userIds),
    Promise.all(
      pageRows.map(async (p) => {
        const [signedUrl, thumbUrl] = await Promise.all([
          createPresignedR2Url(p.storage_path, POST_PHOTO_URL_TTL).catch(() => ""),
          p.thumbnail_storage_path
            ? createPresignedR2Url(p.thumbnail_storage_path, POST_PHOTO_URL_TTL).catch(() => "")
            : Promise.resolve(""),
        ]);
        return { signedUrl, thumbnailUrl: thumbUrl };
      }),
    ),
  ]);

  const groupMap = new Map(
    ((groupRows ?? []) as Array<{ id: string; name: string; deleted_at: string | null }>).map(
      (g) => [g.id, g],
    ),
  );
  const profileMap = new Map(
    (
      (profileRows ?? []) as Array<{ id: string; display_name: string | null; email: string | null }>
    ).map((u) => [u.id, u]),
  );

  const items: AdminModerationPhotoItem[] = pageRows.map((p, idx) => {
    const u = profileMap.get(p.uploaded_by);
    const deleter = p.deleted_by ? profileMap.get(p.deleted_by) : null;
    const grp = groupMap.get(p.group_id);
      const mediaType: MediaKind = isVideoMime(p.mime_type) ? "video" : "image";
      return {
      id: p.id,
      groupId: p.group_id,
      groupName: grp?.name || "Phòng đã xóa vĩnh viễn",
      groupDeletedAt: grp?.deleted_at ?? null,
      isGroupDeleted: Boolean(grp?.deleted_at),
      uploadedBy: p.uploaded_by,
      uploadedByName: u?.display_name?.trim() || "Thành viên",
      uploadedByEmail: u?.email?.trim() || "",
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
      signedUrl: urls[idx]?.signedUrl ?? "",
      thumbnailUrl:
        mediaType === "video"
          ? urls[idx]?.thumbnailUrl ?? ""
          : urls[idx]?.thumbnailUrl || urls[idx]?.signedUrl || "",
      deletedAt: p.deleted_at ?? null,
      deletedBy: p.deleted_by ?? null,
      deletedByName: deleter?.display_name?.trim() || deleter?.email?.trim() || null,
      isDeleted: Boolean(p.deleted_at),
      createdAt: p.created_at,
    };
  });

  return { items, nextCursor, hasMore };
}

export async function softDeleteAdminPhotos(
  adminClient: AdminClient,
  actor: AdminSession,
  photoIds: string[],
  req?: Request,
): Promise<{ deletedCount: number }> {
  const uniqueIds = Array.from(new Set(photoIds.filter((id) => UUID_RE.test(id)))).slice(0, 60);
  if (uniqueIds.length === 0) {
    throw new AppError("INVALID_PHOTO_IDS", "Vui lòng chọn ít nhất một ảnh hợp lệ.", 400);
  }

  const nowIso = new Date().toISOString();
  const { data: updatedRows, error } = await adminClient
    .from("lunch_photos")
    .update({ deleted_at: nowIso, deleted_by: actor.userId })
    .in("id", uniqueIds)
    .is("deleted_at", null)
    .select("id, group_id");

  if (error) {
    throw new AppError("ADMIN_PHOTO_DELETE_FAILED", "Không thể đưa ảnh vào thùng rác.", 500);
  }

  const affected = (updatedRows ?? []) as Array<{ id: string; group_id: string }>;
  const affectedIds = affected.map((r) => r.id);
  if (affectedIds.length === 0) {
    return { deletedCount: 0 };
  }

  const byGroup = new Map<string, string[]>();
  for (const r of affected) {
    const list = byGroup.get(r.group_id) ?? [];
    list.push(r.id);
    byGroup.set(r.group_id, list);
  }
  for (const [gid, pids] of byGroup.entries()) {
    runInBackground(() => broadcastRoomSyncEvent(gid, { kind: "photos_deleted", photoIds: pids }));
  }

  await Promise.all([
    invalidatePublicCaches({ lobby: true, feed: true }),
    recordAdminAuditLog(adminClient, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: affectedIds.length === 1 ? "photo.soft_delete" : "photo.bulk_soft_delete",
      targetType: "photo",
      targetId: affectedIds.length === 1 ? affectedIds[0] : null,
      metadata: { deletedCount: affectedIds.length, photoIds: affectedIds },
      req,
    }),
  ]);

  return { deletedCount: affectedIds.length };
}

export async function restoreAdminPhotos(
  adminClient: AdminClient,
  actor: AdminSession,
  photoIds: string[],
  req?: Request,
): Promise<{ restoredCount: number }> {
  const uniqueIds = Array.from(new Set(photoIds.filter((id) => UUID_RE.test(id)))).slice(0, 60);
  if (uniqueIds.length === 0) {
    throw new AppError("INVALID_PHOTO_IDS", "Vui lòng chọn ít nhất một ảnh hợp lệ.", 400);
  }

  const { data: updatedRows, error } = await adminClient
    .from("lunch_photos")
    .update({ deleted_at: null, deleted_by: null })
    .in("id", uniqueIds)
    .not("deleted_at", "is", null)
    .select("id");

  if (error) {
    throw new AppError("ADMIN_PHOTO_RESTORE_FAILED", "Không thể khôi phục ảnh.", 500);
  }

  const affectedIds = ((updatedRows ?? []) as Array<{ id: string }>).map((r) => r.id);
  if (affectedIds.length === 0) {
    return { restoredCount: 0 };
  }

  await Promise.all([
    invalidatePublicCaches({ lobby: true, feed: true }),
    recordAdminAuditLog(adminClient, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: affectedIds.length === 1 ? "photo.restore" : "photo.bulk_restore",
      targetType: "photo",
      targetId: affectedIds.length === 1 ? affectedIds[0] : null,
      metadata: { restoredCount: affectedIds.length, photoIds: affectedIds },
      req,
    }),
  ]);

  return { restoredCount: affectedIds.length };
}

export async function hardDeleteAdminPhotos(
  adminClient: AdminClient,
  actor: AdminSession,
  photoIds: string[],
  req?: Request,
): Promise<{ deletedCount: number; mediaCount: number }> {
  assertSuperAdminForHardDelete(actor);
  const uniqueIds = Array.from(new Set(photoIds.filter((id) => UUID_RE.test(id)))).slice(0, 60);
  if (uniqueIds.length === 0) {
    throw new AppError("INVALID_PHOTO_IDS", "Vui lòng chọn ít nhất một ảnh hợp lệ.", 400);
  }

  // Ưu tiên Transactional Outbox RPC (migration 0022)
  const rpcRes = await adminClient.rpc("rpc_hard_delete_admin_photos", {
    p_photo_ids: uniqueIds,
  });

  if (!rpcRes.error) {
    const row = (Array.isArray(rpcRes.data) ? rpcRes.data[0] : rpcRes.data) as
      | {
          deleted_photo_ids?: string[] | null;
          affected_group_ids?: string[] | null;
          queued_r2_keys?: number | string | null;
        }
      | null;
    const deletedIds = Array.isArray(row?.deleted_photo_ids) ? row.deleted_photo_ids : [];
    const affectedGroupIds = Array.isArray(row?.affected_group_ids) ? row.affected_group_ids : [];
    const r2KeysQueued = Math.max(0, Number(row?.queued_r2_keys ?? 0) || 0);
    if (deletedIds.length === 0) {
      return { deletedCount: 0, mediaCount: 0 };
    }
    if (r2KeysQueued > 0) {
      runInBackground(() =>
        processR2CleanupQueue(adminClient, {
          batchSize: Math.min(40, r2KeysQueued),
          maxDurationMs: 15_000,
        }),
      );
    }

    await Promise.all([
      invalidatePublicCaches({ lobby: true, feed: true }),
      recordAdminAuditLog(adminClient, {
        actorUserId: actor.userId,
        actorEmail: actor.email,
        action: deletedIds.length === 1 ? "photo.hard_delete" : "photo.bulk_hard_delete",
        targetType: "photo",
        targetId: deletedIds.length === 1 ? deletedIds[0] : null,
        metadata: {
          deletedCount: deletedIds.length,
          photoIds: deletedIds,
          r2KeysQueued,
          r2Mode: "transactional_outbox",
        },
        req,
      }),
    ]);
    for (const gid of affectedGroupIds) {
      runInBackground(() =>
        broadcastRoomSyncEvent(gid, { kind: "photos_deleted", photoIds: deletedIds }),
      );
    }

    return { deletedCount: deletedIds.length, mediaCount: r2KeysQueued };
  }

  const isMissingRpc =
    rpcRes.error.code === "42883" ||
    rpcRes.error.code === "PGRST202" ||
    /could not find the function|does not exist/i.test(rpcRes.error.message ?? "");
  if (!isMissingRpc) {
    throw new AppError("ADMIN_PHOTO_DELETE_FAILED", "Không thể xóa vĩnh viễn ảnh.", 500);
  }

  // Fallback trước khi chạy 0022: LUÔN enqueue R2 TRƯỚC khi xóa DB
  const { data: rows, error: findErr } = await adminClient
    .from("lunch_photos")
    .select("id, group_id, storage_path, thumbnail_storage_path")
    .in("id", uniqueIds)
    .not("deleted_at", "is", null);

  if (findErr) {
    throw new AppError("ADMIN_PHOTO_DELETE_FAILED", "Không thể truy vấn ảnh cần xóa.", 500);
  }

  const found = (rows ?? []) as Array<{
    id: string;
    group_id: string;
    storage_path: string | null;
    thumbnail_storage_path: string | null;
  }>;
  if (found.length === 0) {
    return { deletedCount: 0, mediaCount: 0 };
  }

  const preKeys: string[] = [];
  for (const r of found) {
    if (r.storage_path) preKeys.push(r.storage_path);
    if (r.thumbnail_storage_path) preKeys.push(r.thumbnail_storage_path);
  }
  let r2KeysQueued = 0;
  let r2Mode: "queue" | "direct_fallback" = "queue";
  if (preKeys.length > 0) {
    const enq = await enqueueR2CleanupKeys(adminClient, preKeys, "photo_hard_delete");
    if (enq.failedCount > 0) {
      throw new AppError(
        "R2_ENQUEUE_FAILED",
        "Không thể ghi đầy đủ hàng đợi dọn R2 nên chưa xóa bản ghi ảnh.",
        500,
      );
    }
    r2KeysQueued = enq.queuedCount;
    r2Mode = enq.mode;
  }

  const foundIds = found.map((r) => r.id);
  const { data: deletedRows, error: delErr } = await adminClient
    .from("lunch_photos")
    .delete()
    .in("id", foundIds)
    .not("deleted_at", "is", null)
    .select("id, group_id");
  if (delErr) {
    throw new AppError("ADMIN_PHOTO_DELETE_FAILED", "Không thể xóa vĩnh viễn ảnh.", 500);
  }

  const deleted = (deletedRows ?? []) as Array<{ id: string; group_id: string }>;
  if (deleted.length === 0) {
    return { deletedCount: 0, mediaCount: 0 };
  }
  const deletedIds = deleted.map((r) => r.id);
  const byGroup = new Map<string, string[]>();
  for (const r of deleted) {
    const list = byGroup.get(r.group_id) ?? [];
    list.push(r.id);
    byGroup.set(r.group_id, list);
  }
  if (r2Mode === "queue" && r2KeysQueued > 0) {
    runInBackground(() =>
      processR2CleanupQueue(adminClient, {
        batchSize: Math.min(40, r2KeysQueued),
        maxDurationMs: 15_000,
      }),
    );
  }

  await Promise.all([
    invalidatePublicCaches({ lobby: true, feed: true }),
    recordAdminAuditLog(adminClient, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: deletedIds.length === 1 ? "photo.hard_delete" : "photo.bulk_hard_delete",
      targetType: "photo",
      targetId: deletedIds.length === 1 ? deletedIds[0] : null,
      metadata: { deletedCount: deletedIds.length, photoIds: deletedIds, r2KeysQueued, r2Mode },
      req,
    }),
  ]);
  for (const [gid, pids] of byGroup.entries()) {
    runInBackground(() => broadcastRoomSyncEvent(gid, { kind: "photos_deleted", photoIds: pids }));
  }

  return { deletedCount: deletedIds.length, mediaCount: preKeys.length };
}

export async function listAdminComments(
  adminClient: AdminClient,
  options: {
    q?: string | null;
    groupId?: string | null;
    userId?: string | null;
    status?: AdminModerationStatusFilter;
    cursor?: string | null;
    limit?: number;
  } = {},
): Promise<PaginatedResult<AdminModerationCommentItem>> {
  const limit = clampPageLimit(options.limit, 30, 60);
  const status: AdminModerationStatusFilter = options.status ?? "active";

  let query = adminClient
    .from("room_comments")
    .select("id, group_id, user_id, content, deleted_at, deleted_by, created_at");

  if (status === "active") {
    query = query.is("deleted_at", null);
  } else if (status === "deleted") {
    query = query.not("deleted_at", "is", null);
  }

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
    deleted_at: string | null;
    deleted_by: string | null;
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
  const userIds = Array.from(
    new Set(
      [
        ...pageRows.map((c) => c.user_id),
        ...pageRows.map((c) => c.deleted_by ?? ""),
      ].filter(Boolean),
    ),
  );

  const [{ data: groupRows }, { data: profileRows }] = await Promise.all([
    adminClient.from("groups").select("id, name, deleted_at").in("id", groupIds),
    adminClient.from("profiles").select("id, display_name, email").in("id", userIds),
  ]);

  const groupMap = new Map(
    ((groupRows ?? []) as Array<{ id: string; name: string; deleted_at: string | null }>).map(
      (g) => [g.id, g],
    ),
  );
  const profileMap = new Map(
    (
      (profileRows ?? []) as Array<{ id: string; display_name: string | null; email: string | null }>
    ).map((u) => [u.id, u]),
  );

  const items: AdminModerationCommentItem[] = pageRows.map((c) => {
    const u = profileMap.get(c.user_id);
    const deleter = c.deleted_by ? profileMap.get(c.deleted_by) : null;
    const grp = groupMap.get(c.group_id);
    return {
      id: c.id,
      groupId: c.group_id,
      groupName: grp?.name || "Phòng đã xóa vĩnh viễn",
      groupDeletedAt: grp?.deleted_at ?? null,
      isGroupDeleted: Boolean(grp?.deleted_at),
      userId: c.user_id,
      authorName: u?.display_name?.trim() || "Thành viên",
      authorEmail: u?.email?.trim() || "",
      content: c.content,
      deletedAt: c.deleted_at ?? null,
      deletedBy: c.deleted_by ?? null,
      deletedByName: deleter?.display_name?.trim() || deleter?.email?.trim() || null,
      isDeleted: Boolean(c.deleted_at),
      createdAt: c.created_at,
    };
  });

  return { items, nextCursor, hasMore };
}

export async function softDeleteAdminComments(
  adminClient: AdminClient,
  actor: AdminSession,
  commentIds: string[],
  req?: Request,
): Promise<{ deletedCount: number }> {
  const uniqueIds = Array.from(new Set(commentIds.filter((id) => UUID_RE.test(id)))).slice(0, 80);
  if (uniqueIds.length === 0) {
    throw new AppError("INVALID_COMMENT_IDS", "Vui lòng chọn ít nhất một bình luận hợp lệ.", 400);
  }

  const nowIso = new Date().toISOString();
  const { data: updatedRows, error } = await adminClient
    .from("room_comments")
    .update({ deleted_at: nowIso, deleted_by: actor.userId })
    .in("id", uniqueIds)
    .is("deleted_at", null)
    .select("id, group_id");

  if (error) {
    throw new AppError("ADMIN_COMMENT_DELETE_FAILED", "Không thể đưa bình luận vào thùng rác.", 500);
  }

  const affected = (updatedRows ?? []) as Array<{ id: string; group_id: string }>;
  const affectedIds = affected.map((r) => r.id);
  if (affectedIds.length === 0) {
    return { deletedCount: 0 };
  }

  const byGroup = new Map<string, string[]>();
  for (const r of affected) {
    const list = byGroup.get(r.group_id) ?? [];
    list.push(r.id);
    byGroup.set(r.group_id, list);
  }
  for (const [gid, cids] of byGroup.entries()) {
    runInBackground(() =>
      broadcastRoomSyncEvent(gid, { kind: "comments_deleted", commentIds: cids }),
    );
  }

  await Promise.all([
    invalidatePublicCaches({ lobby: true }),
    recordAdminAuditLog(adminClient, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: affectedIds.length === 1 ? "comment.soft_delete" : "comment.bulk_soft_delete",
      targetType: "comment",
      targetId: affectedIds.length === 1 ? affectedIds[0] : null,
      metadata: { deletedCount: affectedIds.length, commentIds: affectedIds },
      req,
    }),
  ]);

  return { deletedCount: affectedIds.length };
}

export async function restoreAdminComments(
  adminClient: AdminClient,
  actor: AdminSession,
  commentIds: string[],
  req?: Request,
): Promise<{ restoredCount: number }> {
  const uniqueIds = Array.from(new Set(commentIds.filter((id) => UUID_RE.test(id)))).slice(0, 80);
  if (uniqueIds.length === 0) {
    throw new AppError("INVALID_COMMENT_IDS", "Vui lòng chọn ít nhất một bình luận hợp lệ.", 400);
  }

  const { data: updatedRows, error } = await adminClient
    .from("room_comments")
    .update({ deleted_at: null, deleted_by: null })
    .in("id", uniqueIds)
    .not("deleted_at", "is", null)
    .select("id");

  if (error) {
    throw new AppError("ADMIN_COMMENT_RESTORE_FAILED", "Không thể khôi phục bình luận.", 500);
  }

  const affectedIds = ((updatedRows ?? []) as Array<{ id: string }>).map((r) => r.id);
  if (affectedIds.length === 0) {
    return { restoredCount: 0 };
  }

  await Promise.all([
    invalidatePublicCaches({ lobby: true }),
    recordAdminAuditLog(adminClient, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: affectedIds.length === 1 ? "comment.restore" : "comment.bulk_restore",
      targetType: "comment",
      targetId: affectedIds.length === 1 ? affectedIds[0] : null,
      metadata: { restoredCount: affectedIds.length, commentIds: affectedIds },
      req,
    }),
  ]);

  return { restoredCount: affectedIds.length };
}

export async function hardDeleteAdminComments(
  adminClient: AdminClient,
  actor: AdminSession,
  commentIds: string[],
  req?: Request,
): Promise<{ deletedCount: number }> {
  assertSuperAdminForHardDelete(actor);
  const uniqueIds = Array.from(new Set(commentIds.filter((id) => UUID_RE.test(id)))).slice(0, 80);
  if (uniqueIds.length === 0) {
    throw new AppError("INVALID_COMMENT_IDS", "Vui lòng chọn ít nhất một bình luận hợp lệ.", 400);
  }

  const { data: deletedRows, error } = await adminClient
    .from("room_comments")
    .delete()
    .in("id", uniqueIds)
    .not("deleted_at", "is", null)
    .select("id, group_id");

  if (error) {
    throw new AppError("ADMIN_COMMENT_DELETE_FAILED", "Không thể xóa vĩnh viễn bình luận.", 500);
  }

  const deleted = (deletedRows ?? []) as Array<{ id: string; group_id: string }>;
  const deletedIds = deleted.map((r) => r.id);
  if (deletedIds.length === 0) {
    return { deletedCount: 0 };
  }

  const byGroup = new Map<string, string[]>();
  for (const r of deleted) {
    const list = byGroup.get(r.group_id) ?? [];
    list.push(r.id);
    byGroup.set(r.group_id, list);
  }
  for (const [gid, cids] of byGroup.entries()) {
    runInBackground(() =>
      broadcastRoomSyncEvent(gid, { kind: "comments_deleted", commentIds: cids }),
    );
  }

  await Promise.all([
    invalidatePublicCaches({ lobby: true }),
    recordAdminAuditLog(adminClient, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: deletedIds.length === 1 ? "comment.hard_delete" : "comment.bulk_hard_delete",
      targetType: "comment",
      targetId: deletedIds.length === 1 ? deletedIds[0] : null,
      metadata: { deletedCount: deletedIds.length, commentIds: deletedIds },
      req,
    }),
  ]);

  return { deletedCount: deletedIds.length };
}

import { AppError } from "@/lib/data/repository";
import { invalidatePublicCaches } from "@/lib/redis/app-cache";
import { type AdminSession, recordAdminAuditLog } from "@/lib/security/admin-auth";
import { runInBackground } from "@/lib/server/background";
import {
  collectPaginatedQuery,
  enqueueR2CleanupKeys,
  processR2CleanupQueue,
} from "@/lib/storage/r2-cleanup-queue";
import type { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { broadcastRoomSyncEvent } from "@/lib/supabase/realtime-broadcast";

type AdminClient = ReturnType<typeof createSupabaseAdminClient>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const ADMIN_ROOM_BULK_LIMIT = 50;
export const ADMIN_ROOM_PURGE_LIMIT = 100;

export function assertSuperAdminForHardDelete(actor: AdminSession) {
  if (actor.role !== "super_admin") {
    throw new AppError(
      "FORBIDDEN_SUPER_ADMIN_ONLY",
      "Chỉ Super Admin mới có quyền xóa vĩnh viễn dữ liệu khỏi hệ thống và R2.",
      403,
    );
  }
}

export async function collectRoomMediaKeysPaginated(
  adminClient: AdminClient,
  groupIds: string[],
): Promise<string[]> {
  if (groupIds.length === 0) return [];
  const photos = await collectPaginatedQuery<{
    storage_path?: string | null;
    thumbnail_storage_path?: string | null;
  }>((from, to) =>
    adminClient
      .from("lunch_photos")
      .select("storage_path, thumbnail_storage_path")
      .in("group_id", groupIds)
      .order("id", { ascending: true })
      .range(from, to),
  );

  const keys: string[] = [];
  for (const row of photos) {
    if (row.storage_path) keys.push(row.storage_path);
    if (row.thumbnail_storage_path) keys.push(row.thumbnail_storage_path);
  }
  return keys;
}

export async function softDeleteAdminRoom(
  adminClient: AdminClient,
  actor: AdminSession,
  groupId: string,
  req?: Request,
): Promise<{ deletedRoomId: string; deletedName: string }> {
  if (!UUID_RE.test(groupId)) {
    throw new AppError("INVALID_GROUP_ID", "Mã phòng không hợp lệ.", 400);
  }

  const { data: groupRow, error: findErr } = await adminClient
    .from("groups")
    .select("id, name, visibility, created_by, deleted_at")
    .eq("id", groupId)
    .maybeSingle();

  if (findErr) {
    throw new AppError("ADMIN_ROOM_DELETE_FAILED", "Không thể truy vấn phòng cần xóa.", 500);
  }
  if (!groupRow) {
    throw new AppError("GROUP_NOT_FOUND", "Không tìm thấy phòng cần xóa.", 404);
  }

  const typedGroup = groupRow as {
    id: string;
    name: string;
    visibility: string;
    created_by: string;
    deleted_at: string | null;
  };
  if (typedGroup.deleted_at) {
    return { deletedRoomId: groupId, deletedName: typedGroup.name };
  }

  const nowIso = new Date().toISOString();
  const { data: updatedRows, error: updateErr } = await adminClient
    .from("groups")
    .update({ deleted_at: nowIso, deleted_by: actor.userId, updated_at: nowIso })
    .eq("id", groupId)
    .is("deleted_at", null)
    .select("id");

  if (updateErr) {
    throw new AppError("ADMIN_ROOM_DELETE_FAILED", "Không thể đưa phòng vào thùng rác.", 500);
  }
  if (!updatedRows || updatedRows.length === 0) {
    return { deletedRoomId: groupId, deletedName: typedGroup.name };
  }

  await Promise.all([
    invalidatePublicCaches({
      lobby: true,
      feed: typedGroup.visibility !== "private",
    }),
    recordAdminAuditLog(adminClient, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: "room.soft_delete",
      targetType: "group",
      targetId: groupId,
      metadata: {
        name: typedGroup.name,
        visibility: typedGroup.visibility,
        createdBy: typedGroup.created_by,
      },
      req,
    }),
  ]);
  runInBackground(() => broadcastRoomSyncEvent(groupId, { kind: "room_deleted" }));

  return { deletedRoomId: groupId, deletedName: typedGroup.name };
}

export async function restoreAdminRoomById(
  adminClient: AdminClient,
  actor: AdminSession,
  groupId: string,
  req?: Request,
): Promise<boolean> {
  if (!UUID_RE.test(groupId)) {
    throw new AppError("INVALID_GROUP_ID", "Mã phòng không hợp lệ.", 400);
  }

  const { data: groupRow, error: findErr } = await adminClient
    .from("groups")
    .select("id, name, visibility, deleted_at")
    .eq("id", groupId)
    .maybeSingle();

  if (findErr) {
    throw new AppError("ADMIN_ROOM_RESTORE_FAILED", "Không thể truy vấn phòng cần khôi phục.", 500);
  }
  if (!groupRow) {
    throw new AppError("GROUP_NOT_FOUND", "Không tìm thấy phòng cần khôi phục.", 404);
  }

  const typedGroup = groupRow as {
    id: string;
    name: string;
    visibility: string;
    deleted_at: string | null;
  };
  if (!typedGroup.deleted_at) {
    return false;
  }

  const nowIso = new Date().toISOString();
  let updateRes = await adminClient
    .from("groups")
    .update({
      deleted_at: null,
      deleted_by: null,
      deleted_with_user_id: null,
      updated_at: nowIso,
    })
    .eq("id", groupId)
    .not("deleted_at", "is", null)
    .select("id");

  if (
    updateRes.error &&
    (updateRes.error.code === "42703" || /deleted_with_user_id/i.test(updateRes.error.message ?? ""))
  ) {
    updateRes = await adminClient
      .from("groups")
      .update({ deleted_at: null, deleted_by: null, updated_at: nowIso })
      .eq("id", groupId)
      .not("deleted_at", "is", null)
      .select("id");
  }

  if (updateRes.error) {
    throw new AppError("ADMIN_ROOM_RESTORE_FAILED", "Không thể khôi phục phòng.", 500);
  }
  if (!updateRes.data || updateRes.data.length === 0) {
    return false;
  }

  await Promise.all([
    invalidatePublicCaches({
      lobby: true,
      feed: typedGroup.visibility !== "private",
    }),
    recordAdminAuditLog(adminClient, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: "room.restore",
      targetType: "group",
      targetId: groupId,
      metadata: { name: typedGroup.name },
      req,
    }),
  ]);
  return true;
}

function isMissingRpcError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return (
    error.code === "42883" ||
    error.code === "PGRST202" ||
    /could not find the function|does not exist/i.test(error.message ?? "")
  );
}

export async function hardDeleteAdminRoom(
  adminClient: AdminClient,
  actor: AdminSession,
  groupId: string,
  req?: Request,
): Promise<{ deletedRoomId: string; deletedName: string; mediaCount: number }> {
  assertSuperAdminForHardDelete(actor);
  if (!UUID_RE.test(groupId)) {
    throw new AppError("INVALID_GROUP_ID", "Mã phòng không hợp lệ.", 400);
  }

  // Ưu tiên Transactional Outbox RPC (migration 0022): enqueue R2 & DELETE trong 1 transaction
  const rpcRes = await adminClient.rpc("rpc_hard_delete_admin_rooms", {
    p_group_ids: [groupId],
    p_cutoff: null,
  });

  if (!rpcRes.error) {
    const row = (Array.isArray(rpcRes.data) ? rpcRes.data[0] : rpcRes.data) as
      | {
          deleted_group_ids?: string[] | null;
          deleted_names?: string[] | null;
          has_public?: boolean | null;
          queued_r2_keys?: number | string | null;
        }
      | null;
    const deletedIds = Array.isArray(row?.deleted_group_ids) ? row.deleted_group_ids : [];
    if (deletedIds.length === 0) {
      const { data: existing } = await adminClient
        .from("groups")
        .select("id, deleted_at")
        .eq("id", groupId)
        .maybeSingle();
      if (!existing) {
        throw new AppError("GROUP_NOT_FOUND", "Không tìm thấy phòng cần xóa.", 404);
      }
      throw new AppError(
        "ROOM_RESTORED_CONFLICT",
        "Phòng không nằm trong thùng rác hoặc vừa được khôi phục bởi quản trị viên khác.",
        409,
      );
    }

    const deletedName = row?.deleted_names?.[0] ?? "Phòng";
    const r2Queued = Math.max(0, Number(row?.queued_r2_keys ?? 0) || 0);
    if (r2Queued > 0) {
      runInBackground(() =>
        processR2CleanupQueue(adminClient, {
          batchSize: Math.min(40, r2Queued),
          maxDurationMs: 20_000,
        }),
      );
    }

    await Promise.all([
      invalidatePublicCaches({ lobby: true, feed: Boolean(row?.has_public) }),
      recordAdminAuditLog(adminClient, {
        actorUserId: actor.userId,
        actorEmail: actor.email,
        action: "room.hard_delete",
        targetType: "group",
        targetId: groupId,
        metadata: {
          name: deletedName,
          r2KeysQueued: r2Queued,
          r2CleanupStatus: r2Queued > 0 ? "queued" : "none",
          r2Mode: "transactional_outbox",
        },
        req,
      }),
    ]);
    runInBackground(() => broadcastRoomSyncEvent(groupId, { kind: "room_deleted" }));

    return {
      deletedRoomId: groupId,
      deletedName,
      mediaCount: r2Queued,
    };
  }

  if (!isMissingRpcError(rpcRes.error)) {
    throw new AppError("ADMIN_ROOM_DELETE_FAILED", "Không thể xóa vĩnh viễn phòng này.", 500);
  }

  // Fallback trước khi chạy 0022: LUÔN enqueue R2 keys TRƯỚC khi xóa DB để không thất lạc file
  const { data: groupRow, error: groupErr } = await adminClient
    .from("groups")
    .select("id, name, visibility, created_by, cover_storage_path, deleted_at")
    .eq("id", groupId)
    .maybeSingle();

  if (groupErr) {
    throw new AppError("ADMIN_ROOM_DELETE_FAILED", "Không thể kiểm tra phòng cần xóa.", 500);
  }
  if (!groupRow) {
    throw new AppError("GROUP_NOT_FOUND", "Không tìm thấy phòng cần xóa.", 404);
  }

  const typedGroup = groupRow as {
    id: string;
    name: string;
    visibility: string;
    created_by: string;
    cover_storage_path?: string | null;
    deleted_at: string | null;
  };
  if (!typedGroup.deleted_at) {
    throw new AppError(
      "ROOM_NOT_IN_TRASH",
      "Chỉ có thể xóa vĩnh viễn phòng đang nằm trong thùng rác.",
      409,
    );
  }

  let photoKeys: string[];
  try {
    photoKeys = await collectRoomMediaKeysPaginated(adminClient, [groupId]);
  } catch {
    throw new AppError(
      "ADMIN_ROOM_DELETE_FAILED",
      "Không thể kiểm kê ảnh của phòng trước khi xóa vĩnh viễn.",
      500,
    );
  }

  const keySet = new Set<string>(photoKeys);
  if (typedGroup.cover_storage_path) keySet.add(typedGroup.cover_storage_path);
  const keys = Array.from(keySet);
  let r2Queued = 0;
  let r2Mode: "queue" | "direct_fallback" = "queue";

  if (keys.length > 0) {
    const enq = await enqueueR2CleanupKeys(adminClient, keys, `room_hard_delete:${groupId}`);
    if (enq.failedCount > 0) {
      throw new AppError(
        "R2_ENQUEUE_FAILED",
        "Không thể ghi đầy đủ hàng đợi dọn R2 nên chưa xóa bản ghi phòng.",
        500,
      );
    }
    r2Queued = enq.queuedCount;
    r2Mode = enq.mode;
  }

  const { data: deletedRows, error: deleteErr } = await adminClient
    .from("groups")
    .delete()
    .eq("id", groupId)
    .not("deleted_at", "is", null)
    .select("id, name");

  if (deleteErr) {
    throw new AppError("ADMIN_ROOM_DELETE_FAILED", "Không thể xóa vĩnh viễn phòng này.", 500);
  }
  if (!deletedRows || deletedRows.length === 0) {
    throw new AppError(
      "ROOM_RESTORED_CONFLICT",
      "Phòng vừa được khôi phục bởi quản trị viên khác nên không bị xóa vĩnh viễn.",
      409,
    );
  }

  if (r2Mode === "queue" && r2Queued > 0) {
    runInBackground(() =>
      processR2CleanupQueue(adminClient, {
        batchSize: Math.min(40, r2Queued),
        maxDurationMs: 20_000,
      }),
    );
  }

  await Promise.all([
    invalidatePublicCaches({
      lobby: true,
      feed: typedGroup.visibility !== "private",
    }),
    recordAdminAuditLog(adminClient, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: "room.hard_delete",
      targetType: "group",
      targetId: groupId,
      metadata: {
        name: typedGroup.name,
        visibility: typedGroup.visibility,
        createdBy: typedGroup.created_by,
        r2KeysQueued: r2Queued,
        r2CleanupStatus: r2Queued > 0 ? "queued" : "none",
        r2Mode,
      },
      req,
    }),
  ]);
  runInBackground(() => broadcastRoomSyncEvent(groupId, { kind: "room_deleted" }));

  return {
    deletedRoomId: groupId,
    deletedName: typedGroup.name,
    mediaCount: keySet.size,
  };
}

export async function bulkSoftDeleteAdminRooms(
  adminClient: AdminClient,
  actor: AdminSession,
  groupIds: string[],
  req?: Request,
  options?: { skipAudit?: boolean },
): Promise<{ deletedCount: number }> {
  const uniqueIds = Array.from(new Set(groupIds.filter((id) => UUID_RE.test(id)))).slice(
    0,
    ADMIN_ROOM_BULK_LIMIT,
  );
  if (uniqueIds.length === 0) {
    throw new AppError("INVALID_GROUP_IDS", "Vui lòng chọn ít nhất một phòng hợp lệ.", 400);
  }

  const nowIso = new Date().toISOString();
  const { data: updatedRows, error } = await adminClient
    .from("groups")
    .update({ deleted_at: nowIso, deleted_by: actor.userId, updated_at: nowIso })
    .in("id", uniqueIds)
    .is("deleted_at", null)
    .select("id, visibility");

  if (error) {
    throw new AppError(
      "ADMIN_ROOM_BULK_DELETE_FAILED",
      "Không thể đưa hàng loạt phòng vào thùng rác.",
      500,
    );
  }

  const affected = (updatedRows ?? []) as Array<{ id: string; visibility?: string }>;
  const affectedIds = affected.map((g) => g.id);
  if (affectedIds.length === 0) {
    return { deletedCount: 0 };
  }
  const hasPublic = affected.some((g) => g.visibility !== "private");

  await Promise.all([
    invalidatePublicCaches({ lobby: true, feed: hasPublic }),
    options?.skipAudit
      ? Promise.resolve()
      : recordAdminAuditLog(adminClient, {
          actorUserId: actor.userId,
          actorEmail: actor.email,
          action: "room.bulk_soft_delete",
          targetType: "group",
          targetId: null,
          metadata: { deletedCount: affectedIds.length, groupIds: affectedIds },
          req,
        }),
  ]);
  for (const gid of affectedIds) {
    runInBackground(() => broadcastRoomSyncEvent(gid, { kind: "room_deleted" }));
  }

  return { deletedCount: affectedIds.length };
}

export async function bulkRestoreAdminRooms(
  adminClient: AdminClient,
  actor: AdminSession,
  groupIds: string[],
  req?: Request,
): Promise<{ restoredCount: number }> {
  const uniqueIds = Array.from(new Set(groupIds.filter((id) => UUID_RE.test(id)))).slice(
    0,
    ADMIN_ROOM_BULK_LIMIT,
  );
  if (uniqueIds.length === 0) {
    throw new AppError("INVALID_GROUP_IDS", "Vui lòng chọn ít nhất một phòng hợp lệ.", 400);
  }

  const nowIso = new Date().toISOString();
  let updateRes = await adminClient
    .from("groups")
    .update({
      deleted_at: null,
      deleted_by: null,
      deleted_with_user_id: null,
      updated_at: nowIso,
    })
    .in("id", uniqueIds)
    .not("deleted_at", "is", null)
    .select("id, visibility");

  if (
    updateRes.error &&
    (updateRes.error.code === "42703" || /deleted_with_user_id/i.test(updateRes.error.message ?? ""))
  ) {
    updateRes = await adminClient
      .from("groups")
      .update({ deleted_at: null, deleted_by: null, updated_at: nowIso })
      .in("id", uniqueIds)
      .not("deleted_at", "is", null)
      .select("id, visibility");
  }

  if (updateRes.error) {
    throw new AppError(
      "ADMIN_ROOM_BULK_RESTORE_FAILED",
      "Không thể khôi phục hàng loạt phòng.",
      500,
    );
  }

  const affected = (updateRes.data ?? []) as Array<{ id: string; visibility?: string }>;
  const affectedIds = affected.map((g) => g.id);
  if (affectedIds.length === 0) {
    return { restoredCount: 0 };
  }
  const hasPublic = affected.some((g) => g.visibility !== "private");

  await Promise.all([
    invalidatePublicCaches({ lobby: true, feed: hasPublic }),
    recordAdminAuditLog(adminClient, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: "room.bulk_restore",
      targetType: "group",
      targetId: null,
      metadata: { restoredCount: affectedIds.length, groupIds: affectedIds },
      req,
    }),
  ]);

  return { restoredCount: affectedIds.length };
}

export async function bulkHardDeleteAdminRooms(
  adminClient: AdminClient,
  actor: AdminSession,
  groupIds: string[],
  req?: Request,
  options?: { skipAudit?: boolean; cutoffIso?: string },
): Promise<{ deletedCount: number; skippedCount: number; mediaCount: number; r2KeysQueued: number }> {
  assertSuperAdminForHardDelete(actor);
  const uniqueIds = Array.from(new Set(groupIds.filter((id) => UUID_RE.test(id)))).slice(
    0,
    ADMIN_ROOM_BULK_LIMIT,
  );
  if (uniqueIds.length === 0) {
    throw new AppError("INVALID_GROUP_IDS", "Vui lòng chọn ít nhất một phòng hợp lệ.", 400);
  }

  const rpcRes = await adminClient.rpc("rpc_hard_delete_admin_rooms", {
    p_group_ids: uniqueIds,
    p_cutoff: options?.cutoffIso ?? null,
  });

  if (!rpcRes.error) {
    const row = (Array.isArray(rpcRes.data) ? rpcRes.data[0] : rpcRes.data) as
      | {
          deleted_group_ids?: string[] | null;
          has_public?: boolean | null;
          queued_r2_keys?: number | string | null;
        }
      | null;
    const deletedIds = Array.isArray(row?.deleted_group_ids) ? row.deleted_group_ids : [];
    const skippedCount = Math.max(0, uniqueIds.length - deletedIds.length);
    const r2KeysQueued = Math.max(0, Number(row?.queued_r2_keys ?? 0) || 0);

    if (deletedIds.length === 0) {
      return { deletedCount: 0, skippedCount, mediaCount: 0, r2KeysQueued: 0 };
    }
    if (!options?.skipAudit && r2KeysQueued > 0) {
      runInBackground(() =>
        processR2CleanupQueue(adminClient, {
          batchSize: Math.min(40, r2KeysQueued),
          maxDurationMs: 20_000,
        }),
      );
    }

    await Promise.all([
      invalidatePublicCaches({ lobby: true, feed: Boolean(row?.has_public) }),
      options?.skipAudit
        ? Promise.resolve()
        : recordAdminAuditLog(adminClient, {
            actorUserId: actor.userId,
            actorEmail: actor.email,
            action: "room.bulk_hard_delete",
            targetType: "group",
            targetId: null,
            metadata: {
              deletedCount: deletedIds.length,
              skippedCount,
              groupIds: deletedIds,
              r2KeysQueued,
              r2Mode: "transactional_outbox",
            },
            req,
          }),
    ]);
    for (const gid of deletedIds) {
      runInBackground(() => broadcastRoomSyncEvent(gid, { kind: "room_deleted" }));
    }

    return {
      deletedCount: deletedIds.length,
      skippedCount,
      mediaCount: r2KeysQueued,
      r2KeysQueued,
    };
  }

  if (!isMissingRpcError(rpcRes.error)) {
    throw new AppError(
      "ADMIN_ROOM_BULK_DELETE_FAILED",
      "Không thể xóa vĩnh viễn hàng loạt phòng.",
      500,
    );
  }

  // Fallback trước khi chạy 0022: enqueue TRƯỚC khi DELETE
  let selectQuery = adminClient
    .from("groups")
    .select("id, name, visibility, cover_storage_path")
    .in("id", uniqueIds)
    .not("deleted_at", "is", null);

  if (options?.cutoffIso) {
    selectQuery = selectQuery.lte("deleted_at", options.cutoffIso);
  }

  const { data: groups, error: groupErr } = await selectQuery;
  if (groupErr) {
    throw new AppError(
      "ADMIN_ROOM_BULK_DELETE_FAILED",
      "Không thể kiểm tra danh sách phòng trong thùng rác.",
      500,
    );
  }

  const foundGroups = (groups ?? []) as Array<{
    id: string;
    name: string;
    visibility?: string;
    cover_storage_path: string | null;
  }>;
  if (foundGroups.length === 0) {
    return {
      deletedCount: 0,
      skippedCount: uniqueIds.length,
      mediaCount: 0,
      r2KeysQueued: 0,
    };
  }

  const foundIds = foundGroups.map((g) => g.id);
  const photoKeys = await collectRoomMediaKeysPaginated(adminClient, foundIds);
  const keySet = new Set<string>(photoKeys);
  for (const g of foundGroups) {
    if (g.cover_storage_path) keySet.add(g.cover_storage_path);
  }
  const keys = Array.from(keySet);
  let r2KeysQueued = 0;
  let r2Mode: "queue" | "direct_fallback" = "queue";
  if (keys.length > 0) {
    const enq = await enqueueR2CleanupKeys(adminClient, keys, "room_bulk_hard_delete");
    if (enq.failedCount > 0) {
      throw new AppError(
        "R2_ENQUEUE_FAILED",
        "Không thể ghi đầy đủ hàng đợi dọn R2 nên chưa xóa hàng loạt phòng.",
        500,
      );
    }
    r2KeysQueued = enq.queuedCount;
    r2Mode = enq.mode;
  }

  let deleteQuery = adminClient
    .from("groups")
    .delete()
    .in("id", foundIds)
    .not("deleted_at", "is", null);

  if (options?.cutoffIso) {
    deleteQuery = deleteQuery.lte("deleted_at", options.cutoffIso);
  }

  const { data: deletedRows, error: deleteErr } = await deleteQuery.select("id, visibility");
  if (deleteErr) {
    throw new AppError(
      "ADMIN_ROOM_BULK_DELETE_FAILED",
      "Không thể xóa vĩnh viễn hàng loạt phòng.",
      500,
    );
  }

  const deleted = (deletedRows ?? []) as Array<{ id: string; visibility?: string }>;
  const deletedIds = deleted.map((g) => g.id);
  const skippedCount = Math.max(0, uniqueIds.length - deletedIds.length);
  if (deletedIds.length === 0) {
    return { deletedCount: 0, skippedCount, mediaCount: 0, r2KeysQueued: 0 };
  }

  if (!options?.skipAudit && r2Mode === "queue" && r2KeysQueued > 0) {
    runInBackground(() =>
      processR2CleanupQueue(adminClient, {
        batchSize: Math.min(40, r2KeysQueued),
        maxDurationMs: 20_000,
      }),
    );
  }

  const hasPublic = deleted.some((g) => g.visibility !== "private");
  await Promise.all([
    invalidatePublicCaches({ lobby: true, feed: hasPublic }),
    options?.skipAudit
      ? Promise.resolve()
      : recordAdminAuditLog(adminClient, {
          actorUserId: actor.userId,
          actorEmail: actor.email,
          action: "room.bulk_hard_delete",
          targetType: "group",
          targetId: null,
          metadata: {
            deletedCount: deletedIds.length,
            skippedCount,
            groupIds: deletedIds,
            r2KeysQueued,
            r2Mode,
          },
          req,
        }),
  ]);
  for (const gid of deletedIds) {
    runInBackground(() => broadcastRoomSyncEvent(gid, { kind: "room_deleted" }));
  }

  return {
    deletedCount: deletedIds.length,
    skippedCount,
    mediaCount: keys.length,
    r2KeysQueued,
  };
}

export async function purgeTrashedAdminRooms(
  adminClient: AdminClient,
  actor: AdminSession,
  olderThanDays: number,
  req?: Request,
): Promise<{
  deletedCount: number;
  skippedCount: number;
  mediaCount: number;
  r2KeysQueued: number;
  hasMore: boolean;
}> {
  assertSuperAdminForHardDelete(actor);
  const safeDays = Math.max(0, Math.min(365, Math.floor(olderThanDays)));
  const cutoffIso = new Date(Date.now() - safeDays * 24 * 60 * 60 * 1000).toISOString();

  // Lấy tối đa ADMIN_ROOM_PURGE_LIMIT + 1 để biết còn phòng quá hạn ở lượt sau không
  const { data: trashedGroups, error } = await adminClient
    .from("groups")
    .select("id")
    .not("deleted_at", "is", null)
    .lte("deleted_at", cutoffIso)
    .order("deleted_at", { ascending: true })
    .limit(ADMIN_ROOM_PURGE_LIMIT + 1);

  if (error) {
    throw new AppError(
      "ADMIN_PURGE_TRASH_FAILED",
      "Không thể tìm phòng trong thùng rác để dọn.",
      500,
    );
  }

  const allIds = ((trashedGroups ?? []) as Array<{ id: string }>).map((g) => g.id);
  const hasMore = allIds.length > ADMIN_ROOM_PURGE_LIMIT;
  const ids = hasMore ? allIds.slice(0, ADMIN_ROOM_PURGE_LIMIT) : allIds;

  if (ids.length === 0) {
    return {
      deletedCount: 0,
      skippedCount: 0,
      mediaCount: 0,
      r2KeysQueued: 0,
      hasMore: false,
    };
  }

  // Xử lý an toàn theo nhiều batch 50 phòng để đồng bộ với giới hạn 100 phòng trên UI
  let deletedCount = 0;
  let skippedCount = 0;
  let mediaCount = 0;
  let r2KeysQueued = 0;

  for (let i = 0; i < ids.length; i += ADMIN_ROOM_BULK_LIMIT) {
    const batch = ids.slice(i, i + ADMIN_ROOM_BULK_LIMIT);
    const res = await bulkHardDeleteAdminRooms(adminClient, actor, batch, req, {
      skipAudit: true,
      cutoffIso,
    });
    deletedCount += res.deletedCount;
    skippedCount += res.skippedCount;
    mediaCount += res.mediaCount;
    r2KeysQueued += res.r2KeysQueued;
  }

  if (r2KeysQueued > 0) {
    runInBackground(() =>
      processR2CleanupQueue(adminClient, { batchSize: 40, maxDurationMs: 20_000 }),
    );
  }

  await recordAdminAuditLog(adminClient, {
    actorUserId: actor.userId,
    actorEmail: actor.email,
    action: "room.purge_trash",
    targetType: "group",
    targetId: null,
    metadata: {
      olderThanDays: safeDays,
      cutoffIso,
      deletedCount,
      skippedCount,
      mediaCount,
      r2KeysQueued,
      hasMore,
    },
    req,
  });

  return { deletedCount, skippedCount, mediaCount, r2KeysQueued, hasMore };
}

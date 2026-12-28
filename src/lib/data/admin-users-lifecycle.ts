import { AppError } from "@/lib/data/repository";
import {
  invalidatePublicCaches,
  invalidateUserBanCache,
  invalidateUserProfileCache,
  setCachedUserBanState,
} from "@/lib/redis/app-cache";
import { type AdminSession, recordAdminAuditLog } from "@/lib/security/admin-auth";
import { runInBackground } from "@/lib/server/background";
import {
  collectPaginatedQuery,
  processR2CleanupQueue,
} from "@/lib/storage/r2-cleanup-queue";
import type { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { broadcastRoomSyncEvent } from "@/lib/supabase/realtime-broadcast";

type AdminClient = ReturnType<typeof createSupabaseAdminClient>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function computeRemainingBanDuration(bannedUntil: string | null | undefined): string {
  if (!bannedUntil) return "none";
  const ms = new Date(bannedUntil).getTime() - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return "none";
  const hours = Math.max(1, Math.min(876_000, Math.ceil(ms / 3_600_000)));
  return `${hours}h`;
}

function isMissingColumnError(
  error: { code?: string; message?: string } | null | undefined,
  col: string,
): boolean {
  if (!error) return false;
  return error.code === "42703" || new RegExp(col, "i").test(error.message ?? "");
}

async function assertNotSelfOrActiveAdmin(
  adminClient: AdminClient,
  actor: AdminSession,
  targetUserId: string,
  actionLabel: string,
) {
  if (targetUserId === actor.userId) {
    throw new AppError(
      "CANNOT_TARGET_SELF",
      `Bạn không thể tự ${actionLabel} tài khoản đang đăng nhập.`,
      400,
    );
  }
  const { data: adminRow, error } = await adminClient
    .from("admin_users")
    .select("user_id")
    .eq("user_id", targetUserId)
    .maybeSingle();
  if (error) {
    throw new AppError("ADMIN_CHECK_FAILED", "Không thể kiểm tra quyền quản trị của người dùng.", 500);
  }
  if (adminRow) {
    throw new AppError(
      "CANNOT_TARGET_ADMIN",
      `Không thể ${actionLabel} tài khoản đang có quyền quản trị viên. Hãy thu hồi quyền ở trang Hệ thống trước.`,
      403,
    );
  }
}

export async function softDeleteAdminUser(
  adminClient: AdminClient,
  actor: AdminSession,
  targetUserId: string,
  options: { deleteOwnedRooms?: boolean } = {},
  req?: Request,
): Promise<{ deletedUserId: string; deletedRoomsCount: number }> {
  if (!UUID_RE.test(targetUserId)) {
    throw new AppError("INVALID_USER_ID", "Mã người dùng không hợp lệ.", 400);
  }
  await assertNotSelfOrActiveAdmin(adminClient, actor, targetUserId, "xóa");

  const { data: profileRow, error: profileErr } = await adminClient
    .from("profiles")
    .select("email, display_name, deleted_at, banned_until, ban_reason, banned_by")
    .eq("id", targetUserId)
    .maybeSingle();

  if (profileErr) {
    throw new AppError("USER_DELETE_FAILED", "Không thể truy vấn thông tin người dùng.", 500);
  }
  if (!profileRow) {
    throw new AppError("USER_NOT_FOUND", "Không tìm thấy người dùng cần xóa.", 404);
  }

  const p = profileRow as {
    email?: string | null;
    display_name?: string | null;
    deleted_at?: string | null;
    banned_until?: string | null;
    ban_reason?: string | null;
    banned_by?: string | null;
  };
  if (p.deleted_at) {
    return { deletedUserId: targetUserId, deletedRoomsCount: 0 };
  }

  let ownedList: Array<{ id: string; visibility?: string }>;
  try {
    ownedList = await collectPaginatedQuery<{ id: string; visibility?: string }>((from, to) =>
      adminClient
        .from("groups")
        .select("id, visibility")
        .eq("created_by", targetUserId)
        .is("deleted_at", null)
        .order("id", { ascending: true })
        .range(from, to),
    );
  } catch {
    throw new AppError(
      "USER_ROOMS_CHECK_FAILED",
      "Không thể kiểm tra danh sách phòng của người dùng trước khi xóa.",
      500,
    );
  }

  if (ownedList.length > 0 && !options.deleteOwnedRooms) {
    throw new AppError(
      "USER_OWNS_ROOMS",
      `Người dùng này đang làm chủ ${ownedList.length} phòng hoạt động. Hãy bật tùy chọn "Đưa kèm các phòng đang sở hữu vào thùng rác" để xác nhận.`,
      409,
    );
  }

  const nowIso = new Date().toISOString();
  const ownedIds = ownedList.map((g) => g.id);
  const softDeletedRoomIds: string[] = [];

  // 1. Khóa trên Supabase Auth TRƯỚC khi sửa DB để tránh trạng thái DB xóa nhưng Auth vẫn đăng nhập được
  const { error: authBanErr } = await adminClient.auth.admin.updateUserById(targetUserId, {
    ban_duration: "876000h",
  });
  if (authBanErr) {
    throw new AppError(
      "USER_AUTH_SYNC_FAILED",
      "Không thể khóa tài khoản trên Supabase Auth nên chưa thực hiện xóa mềm.",
      500,
    );
  }

  // 2. Xóa mềm phòng trước (chỉ những phòng chưa bị xóa riêng), gắn deleted_with_user_id
  if (ownedIds.length > 0) {
    for (let i = 0; i < ownedIds.length; i += 200) {
      const slice = ownedIds.slice(i, i + 200);
      let delRes = await adminClient
        .from("groups")
        .update({
          deleted_at: nowIso,
          deleted_by: actor.userId,
          deleted_with_user_id: targetUserId,
          updated_at: nowIso,
        })
        .in("id", slice)
        .is("deleted_at", null)
        .select("id");

      if (delRes.error && isMissingColumnError(delRes.error, "deleted_with_user_id")) {
        delRes = await adminClient
          .from("groups")
          .update({ deleted_at: nowIso, deleted_by: actor.userId, updated_at: nowIso })
          .in("id", slice)
          .is("deleted_at", null)
          .select("id");
      }

      if (delRes.error) {
        // Rollback các phòng đã soft-delete & trả lại trạng thái ban cũ trên Auth
        if (softDeletedRoomIds.length > 0) {
          await adminClient
            .from("groups")
            .update({ deleted_at: null, deleted_by: null, updated_at: new Date().toISOString() })
            .in("id", softDeletedRoomIds);
        }
        await adminClient.auth.admin
          .updateUserById(targetUserId, {
            ban_duration: computeRemainingBanDuration(p.banned_until),
          })
          .catch(() => {});
        throw new AppError(
          "USER_ROOMS_DELETE_FAILED",
          "Không thể đưa các phòng của người dùng vào thùng rác.",
          500,
        );
      }

      for (const r of (delRes.data ?? []) as Array<{ id: string }>) {
        softDeletedRoomIds.push(r.id);
      }
    }
  }

  // 3. Đánh dấu profiles.deleted_at, TUYỆT ĐỐI bảo toàn banned_until / ban_reason / banned_by cũ
  const { error: updateErr } = await adminClient
    .from("profiles")
    .update({
      deleted_at: nowIso,
      deleted_by: actor.userId,
      updated_at: nowIso,
    })
    .eq("id", targetUserId)
    .is("deleted_at", null);

  if (updateErr) {
    // Rollback cả phòng & Auth
    if (softDeletedRoomIds.length > 0) {
      await adminClient
        .from("groups")
        .update({
          deleted_at: null,
          deleted_by: null,
          deleted_with_user_id: null,
          updated_at: new Date().toISOString(),
        })
        .in("id", softDeletedRoomIds)
        .then(undefined, () => {});
    }
    await adminClient.auth.admin
      .updateUserById(targetUserId, {
        ban_duration: computeRemainingBanDuration(p.banned_until),
      })
      .catch(() => {});
    throw new AppError(
      "USER_DELETE_FAILED",
      "Không thể xóa mềm tài khoản. Hãy chắc chắn đã chạy migration 0019/0021 trên Supabase.",
      500,
    );
  }

  const hasPublicRoom = ownedList.some((g) => g.visibility !== "private");
  await Promise.all([
    setCachedUserBanState(targetUserId, {
      bannedUntil: p.banned_until ?? null,
      reason: p.ban_reason ?? null,
      deletedAt: nowIso,
    }),
    invalidateUserProfileCache(targetUserId),
    invalidatePublicCaches({
      lobby: softDeletedRoomIds.length > 0,
      feed: softDeletedRoomIds.length > 0 && hasPublicRoom,
    }),
    recordAdminAuditLog(adminClient, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: "user.soft_delete",
      targetType: "user",
      targetId: targetUserId,
      metadata: {
        email: p.email ?? null,
        displayName: p.display_name ?? null,
        deletedRoomsCount: softDeletedRoomIds.length,
        preservedExistingBan: Boolean(p.banned_until && new Date(p.banned_until).getTime() > Date.now()),
      },
      req,
    }),
  ]);

  for (const gid of softDeletedRoomIds) {
    runInBackground(() => broadcastRoomSyncEvent(gid, { kind: "room_deleted" }));
  }

  return { deletedUserId: targetUserId, deletedRoomsCount: softDeletedRoomIds.length };
}

function isMissingRpcError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return (
    error.code === "42883" ||
    error.code === "PGRST202" ||
    /could not find the function|does not exist/i.test(error.message ?? "")
  );
}

function isAuthUserNotFoundError(err: { status?: number; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return err.status === 404 || /user not found|not found/i.test(err.message ?? "");
}

function mapUserLifecycleRpcError(error: { message?: string; code?: string }): AppError {
  const msg = error.message || "";
  if (msg.includes("USER_NOT_FOUND")) {
    return new AppError("USER_NOT_FOUND", "Không tìm thấy người dùng.", 404);
  }
  if (msg.includes("USER_NOT_IN_TRASH")) {
    return new AppError(
      "USER_NOT_IN_TRASH",
      "Chỉ có thể xóa vĩnh viễn tài khoản đã nằm trong thùng rác.",
      409,
    );
  }
  if (msg.includes("USER_NOT_DELETED")) {
    return new AppError(
      "USER_NOT_DELETED",
      "Tài khoản này không nằm trong thùng rác nên không thể khôi phục.",
      409,
    );
  }
  if (msg.includes("USER_HARD_DELETE_IN_PROGRESS")) {
    return new AppError(
      "USER_HARD_DELETE_IN_PROGRESS",
      "Tài khoản này đang trong quá trình xóa vĩnh viễn. Vui lòng thử lại sau ít phút.",
      409,
    );
  }
  if (msg.includes("USER_HAS_ACTIVE_ROOMS")) {
    return new AppError(
      "USER_HAS_ACTIVE_ROOMS",
      "Tài khoản đang sở hữu phòng chưa nằm trong thùng rác (có thể vừa được khôi phục hoặc chuyển quyền). Vui lòng tải lại và kiểm tra trước khi xóa vĩnh viễn.",
      409,
    );
  }
  if (msg.includes("USER_OWNS_ROOMS")) {
    return new AppError(
      "USER_OWNS_ROOMS",
      'Người dùng này đang làm chủ phòng trong thùng rác. Hãy bật tùy chọn "Xóa kèm các phòng đang sở hữu" để xác nhận.',
      409,
    );
  }
  return new AppError("USER_LIFECYCLE_FAILED", "Không thể xử lý trạng thái tài khoản.", 500);
}

export async function restoreAdminUserLifecycle(
  adminClient: AdminClient,
  actor: AdminSession,
  targetUserId: string,
  options: { restoreOwnedRooms?: boolean } = {},
  req?: Request,
): Promise<{ restoredRoomsCount: number; preservedBan: boolean }> {
  if (!UUID_RE.test(targetUserId)) {
    throw new AppError("INVALID_USER_ID", "Mã người dùng không hợp lệ.", 400);
  }

  // 1. Dùng RPC khóa dòng profiles FOR UPDATE để chống race với hard delete
  let restoredEmail: string | null = null;
  let restoredDisplayName: string | null = null;
  let restoredBannedUntil: string | null = null;
  let restoredBanReason: string | null = null;
  let restoredGroupIds: string[] = [];
  let restoredHasPublic = false;

  const rpcRes = await adminClient.rpc("rpc_restore_admin_user", {
    p_user_id: targetUserId,
    p_restore_owned_rooms: Boolean(options.restoreOwnedRooms),
  });

  if (!rpcRes.error) {
    const row = (Array.isArray(rpcRes.data) ? rpcRes.data[0] : rpcRes.data) as
      | {
          email?: string | null;
          display_name?: string | null;
          banned_until?: string | null;
          ban_reason?: string | null;
          restored_group_ids?: string[] | null;
          restored_has_public?: boolean | null;
        }
      | null;
    if (!row) {
      throw new AppError("USER_NOT_FOUND", "Không tìm thấy người dùng cần khôi phục.", 404);
    }
    restoredEmail = row.email ?? null;
    restoredDisplayName = row.display_name ?? null;
    restoredBannedUntil = row.banned_until ?? null;
    restoredBanReason = row.ban_reason ?? null;
    restoredGroupIds = Array.isArray(row.restored_group_ids) ? row.restored_group_ids : [];
    restoredHasPublic = Boolean(row.restored_has_public);
  } else if (isMissingRpcError(rpcRes.error)) {
    // Fallback an toàn trước khi chạy migration 0022
    const { data: profileRow, error: profileErr } = await adminClient
      .from("profiles")
      .select("email, display_name, deleted_at, deleted_by, banned_until, ban_reason")
      .eq("id", targetUserId)
      .maybeSingle();

    if (profileErr) {
      throw new AppError("USER_RESTORE_FAILED", "Không thể truy vấn thông tin người dùng.", 500);
    }
    if (!profileRow) {
      throw new AppError("USER_NOT_FOUND", "Không tìm thấy người dùng cần khôi phục.", 404);
    }

    const p = profileRow as {
      email?: string | null;
      display_name?: string | null;
      deleted_at?: string | null;
      banned_until?: string | null;
      ban_reason?: string | null;
    };
    if (!p.deleted_at) {
      throw new AppError(
        "USER_NOT_DELETED",
        "Tài khoản này không nằm trong thùng rác nên không thể khôi phục.",
        409,
      );
    }

    const nowIso = new Date().toISOString();
    const { data: updatedRows, error: updateErr } = await adminClient
      .from("profiles")
      .update({
        deleted_at: null,
        deleted_by: null,
        updated_at: nowIso,
      })
      .eq("id", targetUserId)
      .not("deleted_at", "is", null)
      .select("id");

    if (updateErr) {
      throw new AppError("USER_RESTORE_FAILED", "Không thể khôi phục tài khoản.", 500);
    }
    if (!updatedRows || updatedRows.length === 0) {
      throw new AppError(
        "USER_RESTORE_CONFLICT",
        "Trạng thái tài khoản vừa thay đổi. Vui lòng tải lại trang.",
        409,
      );
    }

    restoredEmail = p.email ?? null;
    restoredDisplayName = p.display_name ?? null;
    restoredBannedUntil = p.banned_until ?? null;
    restoredBanReason = p.ban_reason ?? null;

    if (options.restoreOwnedRooms) {
      let restoreRes = await adminClient
        .from("groups")
        .update({
          deleted_at: null,
          deleted_by: null,
          deleted_with_user_id: null,
          updated_at: nowIso,
        })
        .eq("created_by", targetUserId)
        .eq("deleted_with_user_id", targetUserId)
        .not("deleted_at", "is", null)
        .select("id, visibility");

      if (restoreRes.error && isMissingColumnError(restoreRes.error, "deleted_with_user_id")) {
        const delMs = new Date(p.deleted_at).getTime();
        restoreRes = await adminClient
          .from("groups")
          .update({ deleted_at: null, deleted_by: null, updated_at: nowIso })
          .eq("created_by", targetUserId)
          .not("deleted_at", "is", null)
          .gte("deleted_at", new Date(delMs - 5_000).toISOString())
          .lte("deleted_at", new Date(delMs + 5_000).toISOString())
          .select("id, visibility");
      }

      if (!restoreRes.error) {
        const restored = (restoreRes.data ?? []) as Array<{ id: string; visibility?: string }>;
        restoredGroupIds = restored.map((r) => r.id);
        restoredHasPublic = restored.some((r) => r.visibility !== "private");
      }
    }
  } else {
    throw mapUserLifecycleRpcError(rpcRes.error);
  }

  // 2. Đồng bộ trạng thái trên Supabase Auth (bảo toàn ban cũ nếu còn hiệu lực)
  const targetBanDuration = computeRemainingBanDuration(restoredBannedUntil);
  const preservedBan = targetBanDuration !== "none";
  const { error: authErr } = await adminClient.auth.admin.updateUserById(targetUserId, {
    ban_duration: targetBanDuration,
  });
  if (authErr) {
    // Rollback DB về trạng thái thùng rác để giữ nhất quán với Auth
    const rollbackIso = new Date().toISOString();
    await adminClient
      .from("profiles")
      .update({ deleted_at: rollbackIso, deleted_by: actor.userId, updated_at: rollbackIso })
      .eq("id", targetUserId)
      .then(undefined, () => {});
    if (restoredGroupIds.length > 0) {
      await adminClient
        .from("groups")
        .update({
          deleted_at: rollbackIso,
          deleted_by: actor.userId,
          deleted_with_user_id: targetUserId,
          updated_at: rollbackIso,
        })
        .in("id", restoredGroupIds)
        .then(undefined, () => {});
    }
    throw new AppError(
      "USER_AUTH_SYNC_FAILED",
      "Không thể đồng bộ trạng thái tài khoản trên Supabase Auth nên đã hoàn tác khôi phục.",
      500,
    );
  }

  const restoredRoomsCount = restoredGroupIds.length;
  await Promise.all([
    setCachedUserBanState(targetUserId, {
      bannedUntil: preservedBan ? restoredBannedUntil : null,
      reason: preservedBan ? restoredBanReason : null,
      deletedAt: null,
    }),
    invalidateUserProfileCache(targetUserId),
    invalidatePublicCaches({
      lobby: restoredRoomsCount > 0,
      feed: restoredRoomsCount > 0 && restoredHasPublic,
    }),
    recordAdminAuditLog(adminClient, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: "user.restore",
      targetType: "user",
      targetId: targetUserId,
      metadata: {
        email: restoredEmail,
        displayName: restoredDisplayName,
        restoredRoomsCount,
        preservedBan,
      },
      req,
    }),
  ]);

  return { restoredRoomsCount, preservedBan };
}

export async function hardDeleteAdminUser(
  adminClient: AdminClient,
  actor: AdminSession,
  targetUserId: string,
  options: { deleteOwnedRooms?: boolean } = {},
  req?: Request,
): Promise<{ deletedUserId: string; deletedRoomsCount: number }> {
  if (actor.role !== "super_admin") {
    throw new AppError(
      "FORBIDDEN_SUPER_ADMIN_ONLY",
      "Chỉ Super Admin mới có quyền xóa vĩnh viễn tài khoản người dùng.",
      403,
    );
  }
  if (!UUID_RE.test(targetUserId)) {
    throw new AppError("INVALID_USER_ID", "Mã người dùng không hợp lệ.", 400);
  }
  await assertNotSelfOrActiveAdmin(adminClient, actor, targetUserId, "xóa");

  // Pha 1 (trong 1 transaction PostgreSQL):
  // khóa profiles + groups FOR UPDATE, chặn xóa nếu user/phòng vừa được restore hoặc chuyển chủ,
  // ghi TOÀN BỘ key R2 vào r2_cleanup_queue, xóa phòng thùng rác và đặt hard_deleting_at.
  const beginRes = await adminClient.rpc("rpc_begin_user_hard_delete", {
    p_user_id: targetUserId,
    p_delete_owned_rooms: Boolean(options.deleteOwnedRooms),
    p_stale_minutes: 10,
  });

  if (beginRes.error) {
    if (isMissingRpcError(beginRes.error)) {
      throw new AppError(
        "MIGRATION_REQUIRED",
        "Vui lòng chạy migration 0022_transactional_integrity_invites_and_r2_outbox.sql trên Supabase trước khi xóa vĩnh viễn tài khoản.",
        503,
      );
    }
    throw mapUserLifecycleRpcError(beginRes.error);
  }

  const beginRow = (Array.isArray(beginRes.data) ? beginRes.data[0] : beginRes.data) as
    | {
        email?: string | null;
        display_name?: string | null;
        deleted_group_ids?: string[] | null;
        queued_r2_keys?: number | string | null;
        was_retry?: boolean | null;
      }
    | null;

  if (!beginRow) {
    throw new AppError("USER_NOT_FOUND", "Không tìm thấy người dùng cần xóa.", 404);
  }

  const deletedGroupIds = Array.isArray(beginRow.deleted_group_ids)
    ? beginRow.deleted_group_ids
    : [];
  const r2KeysQueued = Math.max(0, Number(beginRow.queued_r2_keys ?? 0) || 0);
  const wasRetry = Boolean(beginRow.was_retry);

  // Pha 2: xóa trên Supabase Auth (nằm ngoài transaction DB).
  // Nếu trả 404 (đã xóa trước đó khi retry) -> coi như idempotent success.
  const { error: delAuthErr } = await adminClient.auth.admin.deleteUser(targetUserId);
  if (delAuthErr && !isAuthUserNotFoundError(delAuthErr)) {
    if (r2KeysQueued > 0) {
      runInBackground(() =>
        processR2CleanupQueue(adminClient, {
          batchSize: Math.min(40, r2KeysQueued),
          maxDurationMs: 20_000,
        }),
      );
    }
    await recordAdminAuditLog(adminClient, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: "user.hard_delete",
      targetType: "user",
      targetId: targetUserId,
      metadata: {
        partialFailure: true,
        wasRetry,
        authError: delAuthErr.message,
        deletedRoomsCount: deletedGroupIds.length,
        r2KeysQueued,
      },
      req,
    }).catch(() => {});
    throw new AppError(
      "USER_AUTH_DELETE_FAILED",
      "Đã khóa & xóa dữ liệu phòng nhưng chưa xóa được tài khoản trên Supabase Auth. Vui lòng thử lại để hoàn tất.",
      500,
    );
  }

  if (r2KeysQueued > 0) {
    runInBackground(() =>
      processR2CleanupQueue(adminClient, {
        batchSize: Math.min(40, r2KeysQueued),
        maxDurationMs: 20_000,
      }),
    );
  }

  await Promise.all([
    invalidateUserProfileCache(targetUserId),
    invalidateUserBanCache(targetUserId),
    invalidatePublicCaches({ lobby: true, feed: true }),
    recordAdminAuditLog(adminClient, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: "user.hard_delete",
      targetType: "user",
      targetId: targetUserId,
      metadata: {
        email: beginRow.email ?? null,
        displayName: beginRow.display_name ?? null,
        deletedRoomsCount: deletedGroupIds.length,
        r2KeysQueued,
        wasRetry,
      },
      req,
    }),
  ]);

  for (const gid of deletedGroupIds) {
    runInBackground(() => broadcastRoomSyncEvent(gid, { kind: "room_deleted" }));
  }

  return { deletedUserId: targetUserId, deletedRoomsCount: deletedGroupIds.length };
}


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
  enqueueR2CleanupKeys,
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
    deleted_by?: string | null;
    banned_until?: string | null;
    ban_reason?: string | null;
  };
  if (!p.deleted_at) {
    throw new AppError(
      "USER_NOT_DELETED",
      "Tài khoản này không nằm trong thùng rác nên không thể khôi phục.",
      400,
    );
  }

  const targetBanDuration = computeRemainingBanDuration(p.banned_until);
  const preservedBan = targetBanDuration !== "none";

  // 1. Khôi phục trạng thái trên Auth (nếu còn ban cũ còn hiệu lực thì giữ nguyên!)
  const { error: authErr } = await adminClient.auth.admin.updateUserById(targetUserId, {
    ban_duration: targetBanDuration,
  });
  if (authErr) {
    throw new AppError(
      "USER_AUTH_SYNC_FAILED",
      "Không thể đồng bộ trạng thái tài khoản trên Supabase Auth nên chưa khôi phục.",
      500,
    );
  }

  // 2. Xóa deleted_at/deleted_by trên profiles, KHÔNG xóa banned_until/ban_reason cũ
  const nowIso = new Date().toISOString();
  const { error: updateErr } = await adminClient
    .from("profiles")
    .update({
      deleted_at: null,
      deleted_by: null,
      updated_at: nowIso,
    })
    .eq("id", targetUserId)
    .not("deleted_at", "is", null);

  if (updateErr) {
    await adminClient.auth.admin
      .updateUserById(targetUserId, { ban_duration: "876000h" })
      .catch(() => {});
    throw new AppError("USER_RESTORE_FAILED", "Không thể khôi phục tài khoản.", 500);
  }

  // 3. Nếu chọn khôi phục phòng kèm theo, CHỈ khôi phục phòng bị xóa cùng tài khoản
  let restoredRoomsCount = 0;
  let restoredHasPublic = false;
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
      // Fallback trước khi áp dụng 0021: chỉ khôi phục phòng xóa trong khung ±5 giây quanh deleted_at của user
      const delMs = new Date(p.deleted_at).getTime();
      const winStart = new Date(delMs - 5_000).toISOString();
      const winEnd = new Date(delMs + 5_000).toISOString();
      restoreRes = await adminClient
        .from("groups")
        .update({ deleted_at: null, deleted_by: null, updated_at: nowIso })
        .eq("created_by", targetUserId)
        .not("deleted_at", "is", null)
        .gte("deleted_at", winStart)
        .lte("deleted_at", winEnd)
        .select("id, visibility");
    }

    if (restoreRes.error) {
      console.error("[USER_RESTORE_ROOMS_ERROR]", { targetUserId, error: restoreRes.error });
    } else {
      const restored = (restoreRes.data ?? []) as Array<{ id: string; visibility?: string }>;
      restoredRoomsCount = restored.length;
      restoredHasPublic = restored.some((r) => r.visibility !== "private");
    }
  }

  await Promise.all([
    setCachedUserBanState(targetUserId, {
      bannedUntil: preservedBan ? p.banned_until ?? null : null,
      reason: preservedBan ? p.ban_reason ?? null : null,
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
        email: p.email ?? null,
        displayName: p.display_name ?? null,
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

  const { data: profileRow, error: profileErr } = await adminClient
    .from("profiles")
    .select("email, display_name, avatar_key, default_avatar_key, deleted_at")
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
    avatar_key?: string | null;
    default_avatar_key?: string | null;
    deleted_at?: string | null;
  };
  if (!p.deleted_at) {
    throw new AppError(
      "USER_NOT_IN_TRASH",
      "Chỉ có thể xóa vĩnh viễn tài khoản đã nằm trong thùng rác.",
      409,
    );
  }

  let ownedList: Array<{ id: string; cover_storage_path: string | null }>;
  let userPhotos: Array<{ storage_path?: string | null; thumbnail_storage_path?: string | null }>;
  try {
    [ownedList, userPhotos] = await Promise.all([
      collectPaginatedQuery<{ id: string; cover_storage_path: string | null }>((from, to) =>
        adminClient
          .from("groups")
          .select("id, cover_storage_path")
          .eq("created_by", targetUserId)
          .order("id", { ascending: true })
          .range(from, to),
      ),
      collectPaginatedQuery<{ storage_path?: string | null; thumbnail_storage_path?: string | null }>(
        (from, to) =>
          adminClient
            .from("lunch_photos")
            .select("storage_path, thumbnail_storage_path")
            .eq("uploaded_by", targetUserId)
            .order("id", { ascending: true })
            .range(from, to),
      ),
    ]);
  } catch {
    throw new AppError(
      "USER_DELETE_SCAN_FAILED",
      "Không thể kiểm kê đầy đủ phòng và ảnh của người dùng trước khi xóa vĩnh viễn.",
      500,
    );
  }

  if (ownedList.length > 0 && !options.deleteOwnedRooms) {
    throw new AppError(
      "USER_OWNS_ROOMS",
      `Người dùng này đang làm chủ ${ownedList.length} phòng. Hãy bật tùy chọn "Xóa kèm các phòng đang sở hữu" để xác nhận.`,
      409,
    );
  }

  const r2Keys = new Set<string>();
  const roomR2Keys = new Set<string>();
  if (p.avatar_key) r2Keys.add(p.avatar_key);
  if (p.default_avatar_key) r2Keys.add(p.default_avatar_key);

  for (const ph of userPhotos) {
    if (ph.storage_path) r2Keys.add(ph.storage_path);
    if (ph.thumbnail_storage_path) r2Keys.add(ph.thumbnail_storage_path);
  }

  const ownedIds = ownedList.map((g) => g.id);
  if (ownedIds.length > 0) {
    for (const g of ownedList) {
      if (g.cover_storage_path) {
        r2Keys.add(g.cover_storage_path);
        roomR2Keys.add(g.cover_storage_path);
      }
    }

    let roomPhotos: Array<{ storage_path?: string | null; thumbnail_storage_path?: string | null }>;
    try {
      roomPhotos = await collectPaginatedQuery<{
        storage_path?: string | null;
        thumbnail_storage_path?: string | null;
      }>((from, to) =>
        adminClient
          .from("lunch_photos")
          .select("storage_path, thumbnail_storage_path")
          .in("group_id", ownedIds)
          .order("id", { ascending: true })
          .range(from, to),
      );
    } catch {
      throw new AppError(
        "USER_DELETE_SCAN_FAILED",
        "Không thể kiểm kê ảnh trong các phòng sở hữu trước khi xóa vĩnh viễn.",
        500,
      );
    }

    for (const ph of roomPhotos) {
      if (ph.storage_path) {
        r2Keys.add(ph.storage_path);
        roomR2Keys.add(ph.storage_path);
      }
      if (ph.thumbnail_storage_path) {
        r2Keys.add(ph.thumbnail_storage_path);
        roomR2Keys.add(ph.thumbnail_storage_path);
      }
    }

    for (let i = 0; i < ownedIds.length; i += 100) {
      const slice = ownedIds.slice(i, i + 100);
      const { error: delGroupsErr } = await adminClient.from("groups").delete().in("id", slice);
      if (delGroupsErr) {
        throw new AppError(
          "USER_ROOMS_DELETE_FAILED",
          "Không thể xóa các phòng của người dùng.",
          500,
        );
      }
    }
  }

  const { error: delAuthErr } = await adminClient.auth.admin.deleteUser(targetUserId);
  if (delAuthErr) {
    // Nếu phòng đã bị xóa ở trên nhưng xóa Auth lỗi, VẪN phải dọn R2 phòng & ghi audit lỗi một phần
    if (roomR2Keys.size > 0) {
      const partialKeys = Array.from(roomR2Keys);
      await enqueueR2CleanupKeys(
        adminClient,
        partialKeys,
        `user_hard_delete_partial:${targetUserId}`,
      ).catch(() => {});
    }
    await recordAdminAuditLog(adminClient, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: "user.hard_delete",
      targetType: "user",
      targetId: targetUserId,
      metadata: {
        partialFailure: true,
        authError: delAuthErr.message,
        deletedRoomsCount: ownedIds.length,
        roomR2KeysQueued: roomR2Keys.size,
      },
      req,
    }).catch(() => {});
    throw new AppError(
      "USER_DELETE_FAILED",
      "Đã xóa phòng nhưng không thể xóa tài khoản trên Supabase Auth. Vui lòng thử lại.",
      500,
    );
  }

  const allKeys = Array.from(r2Keys);
  let r2KeysQueued = 0;
  if (allKeys.length > 0) {
    try {
      const enq = await enqueueR2CleanupKeys(
        adminClient,
        allKeys,
        `user_hard_delete:${targetUserId}`,
      );
      r2KeysQueued = enq.queuedCount;
      if (enq.mode === "queue" && enq.queuedCount > 0) {
        runInBackground(() =>
          processR2CleanupQueue(adminClient, {
            batchSize: Math.min(40, enq.queuedCount),
            maxDurationMs: 20_000,
          }),
        );
      }
    } catch (err) {
      console.error("[USER_HARD_DELETE_ENQUEUE_ERROR]", { targetUserId, err });
    }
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
        email: p.email ?? null,
        displayName: p.display_name ?? null,
        deletedRoomsCount: ownedIds.length,
        r2KeysQueued,
      },
      req,
    }),
  ]);

  for (const gid of ownedIds) {
    runInBackground(() => broadcastRoomSyncEvent(gid, { kind: "room_deleted" }));
  }

  return { deletedUserId: targetUserId, deletedRoomsCount: ownedIds.length };
}


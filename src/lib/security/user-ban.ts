import { getSupabaseServiceRoleKey, isSupabaseConfigured } from "@/lib/env";
import {
  getCachedUserBanState,
  setCachedUserBanState,
} from "@/lib/redis/app-cache";
import { runInBackground } from "@/lib/server/background";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export interface UserBanStatus {
  isBanned: boolean;
  isDeleted?: boolean;
  bannedUntil: string | null;
  reason: string | null;
}

const UNBANNED: UserBanStatus = {
  isBanned: false,
  isDeleted: false,
  bannedUntil: null,
  reason: null,
};

function evaluateBanState(
  bannedUntil: string | null | undefined,
  reason: string | null | undefined,
  deletedAt?: string | null,
): UserBanStatus {
  if (deletedAt) {
    return {
      isBanned: true,
      isDeleted: true,
      bannedUntil: bannedUntil ?? null,
      reason: "Tài khoản đã bị xóa",
    };
  }
  if (!bannedUntil) return UNBANNED;
  const untilMs = new Date(bannedUntil).getTime();
  if (!Number.isFinite(untilMs) || untilMs <= Date.now()) {
    return UNBANNED;
  }
  return {
    isBanned: true,
    isDeleted: false,
    bannedUntil,
    reason: reason?.trim() || null,
  };
}

export function formatBanMessage(status: UserBanStatus): string {
  if (status.isDeleted) {
    return "Tài khoản này đã bị xóa khỏi hệ thống.";
  }
  const base = status.reason
    ? `Tài khoản của bạn đang bị tạm khóa (${status.reason}).`
    : "Tài khoản của bạn đang bị tạm khóa bởi quản trị viên.";
  if (!status.bannedUntil) return base;
  const untilMs = new Date(status.bannedUntil).getTime();
  // > 20 năm coi như khóa vĩnh viễn
  if (untilMs - Date.now() > 20 * 365 * 24 * 60 * 60 * 1000) {
    return `${base} (Khóa vĩnh viễn)`;
  }
  try {
    const formatted = new Intl.DateTimeFormat("vi-VN", {
      timeZone: "Asia/Ho_Chi_Minh",
      dateStyle: "short",
      timeStyle: "short",
    }).format(new Date(status.bannedUntil));
    return `${base} Mở lại vào ${formatted}.`;
  } catch {
    return base;
  }
}

export async function getUserBanState(userId: string | null | undefined): Promise<UserBanStatus> {
  if (!userId || !isSupabaseConfigured() || !getSupabaseServiceRoleKey()) {
    return UNBANNED;
  }

  const cached = await getCachedUserBanState(userId);
  if (cached !== null) {
    return evaluateBanState(cached.bannedUntil, cached.reason, cached.deletedAt ?? null);
  }

  try {
    const adminClient = createSupabaseAdminClient();
    let res = await adminClient
      .from("profiles")
      .select("banned_until, ban_reason, deleted_at")
      .eq("id", userId)
      .maybeSingle();

    if (
      res.error &&
      (res.error.code === "42703" || /deleted_at/i.test(res.error.message ?? ""))
    ) {
      res = await adminClient
        .from("profiles")
        .select("banned_until, ban_reason")
        .eq("id", userId)
        .maybeSingle() as typeof res;
    }

    if (res.error) {
      // Nếu chưa chạy migration 0017 thì bỏ qua kiểm tra để không chặn app, nhưng luôn log rõ lỗi
      if (res.error.code !== "42703") {
        console.error("[USER_BAN_CHECK_DB_ERROR]", { userId, code: res.error.code, message: res.error.message });
      }
      return UNBANNED;
    }

    const row = res.data as {
      banned_until?: string | null;
      ban_reason?: string | null;
      deleted_at?: string | null;
    } | null;
    const bannedUntil = row?.banned_until ?? null;
    const reason = row?.ban_reason ?? null;
    const deletedAt = row?.deleted_at ?? null;

    runInBackground(() =>
      setCachedUserBanState(userId, { bannedUntil, reason, deletedAt }),
    );
    return evaluateBanState(bannedUntil, reason, deletedAt);
  } catch (err) {
    console.error("[USER_BAN_CHECK_EXCEPTION]", {
      userId,
      error: err instanceof Error ? err.message : String(err),
    });
    return UNBANNED;
  }
}


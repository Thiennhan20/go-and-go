import { getSupabaseServiceRoleKey, isSupabaseConfigured } from "@/lib/env";
import {
  getCachedUserBanState,
  setCachedUserBanState,
} from "@/lib/redis/app-cache";
import { runInBackground } from "@/lib/server/background";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export interface UserBanStatus {
  isBanned: boolean;
  bannedUntil: string | null;
  reason: string | null;
}

const UNBANNED: UserBanStatus = {
  isBanned: false,
  bannedUntil: null,
  reason: null,
};

function evaluateBanState(
  bannedUntil: string | null | undefined,
  reason: string | null | undefined,
): UserBanStatus {
  if (!bannedUntil) return UNBANNED;
  const untilMs = new Date(bannedUntil).getTime();
  if (!Number.isFinite(untilMs) || untilMs <= Date.now()) {
    return UNBANNED;
  }
  return {
    isBanned: true,
    bannedUntil,
    reason: reason?.trim() || null,
  };
}

export function formatBanMessage(status: UserBanStatus): string {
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
    return evaluateBanState(cached.bannedUntil, cached.reason);
  }

  try {
    const adminClient = createSupabaseAdminClient();
    const { data, error } = await adminClient
      .from("profiles")
      .select("banned_until, ban_reason")
      .eq("id", userId)
      .maybeSingle();

    if (error) {
      // Nếu chưa chạy migration 0017 thì bỏ qua kiểm tra để không chặn app
      return UNBANNED;
    }

    const row = data as { banned_until?: string | null; ban_reason?: string | null } | null;
    const bannedUntil = row?.banned_until ?? null;
    const reason = row?.ban_reason ?? null;

    runInBackground(() => setCachedUserBanState(userId, { bannedUntil, reason }));
    return evaluateBanState(bannedUntil, reason);
  } catch {
    return UNBANNED;
  }
}


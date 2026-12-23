import { cache } from "react";
import { AppError } from "@/lib/data/repository";
import { AVATAR_URL_TTL, computeAvatarFlags } from "@/lib/data/supabase/mappers";
import { checkSlidingRateLimit } from "@/lib/domain/rate-limit";
import type { AuthProvider } from "@/lib/domain/types";
import {
  getAdminUserIds,
  getSupabaseServiceRoleKey,
  isSupabaseConfigured,
} from "@/lib/env";
import {
  type AdminRoleValue,
  canMutateAdminRole,
  isAllowedAdminDualKey,
} from "@/lib/security/admin-allowlist";
import { getClientIp } from "@/lib/security/http";
import { createPresignedR2Url } from "@/lib/storage/r2";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  extractUserAuthProvider,
  extractUserContactEmail,
  extractUserDisplayName,
} from "@/lib/supabase/user-identity";

export type AdminRole = AdminRoleValue;
export { canMutateAdminRole };

export interface AdminSession {
  userId: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  hasCustomAvatar: boolean;
  hasDefaultAvatar: boolean;
  authProvider: AuthProvider;
  createdAt: string;
  role: AdminRole;
  adminClient: ReturnType<typeof createSupabaseAdminClient>;
}

export async function verifyAdminDualKey(
  userId: string | null | undefined,
): Promise<{ role: AdminRole } | null> {
  if (!userId) return null;
  const allowlist = getAdminUserIds();
  if (!allowlist.has(userId.trim().toLowerCase())) {
    return null;
  }
  if (!isSupabaseConfigured() || !getSupabaseServiceRoleKey()) {
    return null;
  }

  try {
    const adminClient = createSupabaseAdminClient();
    const { data, error } = await adminClient
      .from("admin_users")
      .select("user_id, role")
      .eq("user_id", userId)
      .maybeSingle();

    if (error || !data) return null;

    const role = (data as { role?: string | null }).role ?? null;
    if (!isAllowedAdminDualKey(userId, allowlist, role)) {
      return null;
    }

    return { role: role as AdminRole };
  } catch {
    return null;
  }
}

/**
 * Xác thực phiên Admin luôn đi thẳng qua Supabase Auth getUser() + DB service_role
 * (tuyệt đối không tin JWT claims cache local hoặc Redis Profile cache).
 */
export const getVerifiedAdminSession = cache(async (): Promise<AdminSession | null> => {
  if (!isSupabaseConfigured() || !getSupabaseServiceRoleKey()) {
    return null;
  }
  const allowlist = getAdminUserIds();
  if (allowlist.size === 0) {
    return null;
  }

  try {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (error || !user || !user.email_confirmed_at) {
      return null;
    }

    if (!allowlist.has(user.id.trim().toLowerCase())) {
      return null;
    }

    const adminClient = createSupabaseAdminClient();
    const [adminRowRes, profileRowRes] = await Promise.all([
      adminClient
        .from("admin_users")
        .select("user_id, role")
        .eq("user_id", user.id)
        .maybeSingle(),
      adminClient
        .from("profiles")
        .select("display_name, email, avatar_key, default_avatar_key, auth_provider, created_at")
        .eq("id", user.id)
        .maybeSingle(),
    ]);

    if (adminRowRes.error || !adminRowRes.data) {
      return null;
    }

    const role = (adminRowRes.data as { role?: string | null }).role ?? null;
    if (!isAllowedAdminDualKey(user.id, allowlist, role)) {
      return null;
    }

    const profileRow = profileRowRes.data as {
      display_name?: string | null;
      email?: string | null;
      avatar_key?: string | null;
      default_avatar_key?: string | null;
      auth_provider?: string | null;
      created_at?: string | null;
    } | null;

    const email = extractUserContactEmail(user, profileRow?.email);
    const displayName =
      extractUserDisplayName(user, profileRow?.display_name) ||
      email ||
      "Quản trị viên";
    const avatarUrl = profileRow?.avatar_key
      ? (await createPresignedR2Url(profileRow.avatar_key, AVATAR_URL_TTL)) || null
      : null;
    const avatarFlags = computeAvatarFlags(
      profileRow?.avatar_key,
      profileRow?.default_avatar_key,
    );

    return {
      userId: user.id,
      email,
      displayName,
      avatarUrl,
      hasCustomAvatar: avatarFlags.hasCustomAvatar,
      hasDefaultAvatar: avatarFlags.hasDefaultAvatar,
      authProvider: extractUserAuthProvider(user, profileRow?.auth_provider),
      createdAt: profileRow?.created_at || new Date().toISOString(),
      role: role as AdminRole,
      adminClient,
    };
  } catch {
    return null;
  }
});

export async function requireAdminApi(
  req?: Request,
  options?: {
    requireSuperAdmin?: boolean;
    rateLimitBucket?: string;
    maxHits?: number;
    windowMs?: number;
  },
): Promise<AdminSession> {
  const session = await getVerifiedAdminSession();
  if (!session) {
    throw new AppError("FORBIDDEN", "Bạn không có quyền truy cập khu vực quản trị.", 403);
  }

  if (options?.requireSuperAdmin && session.role !== "super_admin") {
    throw new AppError(
      "FORBIDDEN_SUPER_ADMIN_ONLY",
      "Chỉ Super Admin mới có quyền thực hiện thao tác này.",
      403,
    );
  }

  if (options?.rateLimitBucket) {
    const limit = await checkSlidingRateLimit(
      `admin:${options.rateLimitBucket}:${session.userId}`,
      options.maxHits ?? 30,
      options.windowMs ?? 5 * 60_000,
    );
    if (!limit.allowed) {
      throw new AppError(
        "RATE_LIMITED",
        `Thao tác quản trị hơi nhanh. Vui lòng đợi ${limit.retryAfterSeconds} giây.`,
        429,
      );
    }
  }

  return session;
}

export async function recordAdminAuditLog(
  adminClient: ReturnType<typeof createSupabaseAdminClient>,
  params: {
    actorUserId: string;
    actorEmail: string;
    action: string;
    targetType: string;
    targetId?: string | null;
    metadata?: Record<string, unknown>;
    req?: Request;
  },
): Promise<void> {
  try {
    const ipAddress = params.req ? getClientIp(params.req) : null;
    const userAgent = params.req?.headers.get("user-agent")?.slice(0, 240) ?? null;

    const { error } = await adminClient.from("admin_audit_logs").insert({
      actor_user_id: params.actorUserId,
      actor_email: params.actorEmail || null,
      action: params.action,
      target_type: params.targetType,
      target_id: params.targetId ?? null,
      metadata: params.metadata ?? {},
      ip_address: ipAddress,
      user_agent: userAgent,
    });

    if (error) {
      console.warn("[ADMIN_AUDIT_LOG_FAILED]", error.message);
    }
  } catch (err) {
    console.warn("[ADMIN_AUDIT_LOG_ERROR]", err instanceof Error ? err.message : String(err));
  }
}

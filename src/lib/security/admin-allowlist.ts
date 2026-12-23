const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseAdminUserIds(raw: string | null | undefined): Set<string> {
  const out = new Set<string>();
  if (!raw || typeof raw !== "string") return out;

  for (const token of raw.split(/[\s,;]+/)) {
    const clean = token.trim().toLowerCase();
    if (clean && UUID_RE.test(clean)) {
      out.add(clean);
    }
  }
  return out;
}

export function isAllowedAdminDualKey(
  userId: string | null | undefined,
  allowlist: ReadonlySet<string>,
  dbAdminRole: string | null | undefined,
): boolean {
  if (!userId || !UUID_RE.test(userId.trim())) {
    return false;
  }
  if (allowlist.size === 0) {
    return false;
  }
  if (!allowlist.has(userId.trim().toLowerCase())) {
    return false;
  }
  return dbAdminRole === "super_admin" || dbAdminRole === "admin";
}

export type AdminRoleValue = "super_admin" | "admin";

export function canMutateAdminRole(params: {
  actorUserId: string;
  actorRole: AdminRoleValue;
  targetUserId: string;
  targetCurrentRole: AdminRoleValue;
  action: "update_role" | "revoke";
  nextRole?: AdminRoleValue;
  remainingSuperAdminCount: number;
}): { allowed: true } | { allowed: false; code: string; message: string } {
  if (params.actorRole !== "super_admin") {
    return {
      allowed: false,
      code: "FORBIDDEN_SUPER_ADMIN_ONLY",
      message: "Chỉ Super Admin mới có quyền quản lý đội ngũ quản trị viên.",
    };
  }

  const isSelf = params.actorUserId.toLowerCase() === params.targetUserId.toLowerCase();
  if (params.action === "revoke" && isSelf) {
    return {
      allowed: false,
      code: "CANNOT_REVOKE_SELF",
      message: "Bạn không thể tự gỡ quyền quản trị của chính mình.",
    };
  }

  const removingSuperAdmin =
    params.targetCurrentRole === "super_admin" &&
    (params.action === "revoke" || params.nextRole === "admin");

  if (removingSuperAdmin && params.remainingSuperAdminCount <= 1) {
    return {
      allowed: false,
      code: "LAST_SUPER_ADMIN",
      message: "Hệ thống phải giữ lại ít nhất một tài khoản Super Admin.",
    };
  }

  if (removingSuperAdmin && isSelf) {
    return {
      allowed: false,
      code: "CANNOT_DEMOTE_SELF",
      message: "Không thể tự hạ quyền Super Admin của chính mình.",
    };
  }

  return { allowed: true };
}


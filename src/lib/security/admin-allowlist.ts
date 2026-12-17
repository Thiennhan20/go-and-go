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


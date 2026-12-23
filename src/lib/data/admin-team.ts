import { AppError } from "@/lib/data/repository";
import { getAdminUserIds } from "@/lib/env";
import {
  type AdminRole,
  type AdminSession,
  canMutateAdminRole,
  recordAdminAuditLog,
} from "@/lib/security/admin-auth";
import type { createSupabaseAdminClient } from "@/lib/supabase/admin";

type AdminClient = ReturnType<typeof createSupabaseAdminClient>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface AdminDirectoryEntry {
  userId: string;
  role: AdminRole;
  note: string | null;
  displayName: string;
  email: string;
  hasEnvKey: boolean;
  createdAt: string;
}

export async function listAdminTeam(adminClient: AdminClient): Promise<AdminDirectoryEntry[]> {
  const allowlist = getAdminUserIds();
  const { data: adminRows, error } = await adminClient
    .from("admin_users")
    .select("user_id, role, note, created_at")
    .order("created_at", { ascending: true });

  if (error) {
    throw new AppError("ADMIN_TEAM_LOAD_FAILED", "Không thể tải danh sách quản trị viên.", 500);
  }

  const rawAdmins = (adminRows ?? []) as Array<{
    user_id: string;
    role: AdminRole;
    note: string | null;
    created_at: string;
  }>;

  const ids = rawAdmins.map((a) => a.user_id);
  const { data: profiles } =
    ids.length > 0
      ? await adminClient
          .from("profiles")
          .select("id, display_name, email")
          .in("id", ids)
      : { data: [] };

  const profileMap = new Map(
    (
      (profiles ?? []) as Array<{ id: string; display_name: string | null; email: string | null }>
    ).map((p) => [p.id, p]),
  );

  return rawAdmins.map((a) => {
    const p = profileMap.get(a.user_id);
    return {
      userId: a.user_id,
      role: a.role,
      note: a.note,
      displayName: p?.display_name?.trim() || "Chưa đặt tên",
      email: p?.email?.trim() || "",
      hasEnvKey: allowlist.has(a.user_id.toLowerCase()),
      createdAt: a.created_at,
    };
  });
}

export async function grantAdminAccess(
  adminClient: AdminClient,
  actor: AdminSession,
  input: { identifier: string; role: AdminRole; note?: string | null },
  req?: Request,
): Promise<AdminDirectoryEntry> {
  if (actor.role !== "super_admin") {
    throw new AppError(
      "FORBIDDEN_SUPER_ADMIN_ONLY",
      "Chỉ Super Admin mới có quyền cấp quyền quản trị.",
      403,
    );
  }

  const clean = input.identifier.trim();
  if (!clean) {
    throw new AppError("INVALID_IDENTIFIER", "Vui lòng nhập email hoặc UUID người dùng.", 400);
  }

  const profileQuery = UUID_RE.test(clean)
    ? adminClient.from("profiles").select("id, display_name, email").eq("id", clean).maybeSingle()
    : adminClient
        .from("profiles")
        .select("id, display_name, email")
        .ilike("email", clean)
        .maybeSingle();

  const { data: profile, error: profileErr } = await profileQuery;
  if (profileErr || !profile) {
    throw new AppError(
      "USER_NOT_FOUND",
      "Không tìm thấy người dùng khớp email hoặc UUID này.",
      404,
    );
  }

  const p = profile as { id: string; display_name: string | null; email: string | null };
  const note = input.note?.trim().slice(0, 160) || null;
  const { data: upserted, error: upsertErr } = await adminClient
    .from("admin_users")
    .upsert({
      user_id: p.id,
      role: input.role,
      note,
      created_by: actor.userId,
      updated_at: new Date().toISOString(),
    })
    .select("user_id, role, note, created_at")
    .single();

  if (upsertErr || !upserted) {
    throw new AppError("ADMIN_GRANT_FAILED", "Không thể cấp quyền quản trị viên.", 500);
  }

  await recordAdminAuditLog(adminClient, {
    actorUserId: actor.userId,
    actorEmail: actor.email,
    action: "admin.grant",
    targetType: "admin_user",
    targetId: p.id,
    metadata: { email: p.email, role: input.role, note },
    req,
  });

  const allowlist = getAdminUserIds();
  return {
    userId: p.id,
    role: input.role,
    note,
    displayName: p.display_name?.trim() || "Chưa đặt tên",
    email: p.email?.trim() || "",
    hasEnvKey: allowlist.has(p.id.toLowerCase()),
    createdAt: (upserted as { created_at: string }).created_at,
  };
}

export async function updateAdminTeamMember(
  adminClient: AdminClient,
  actor: AdminSession,
  targetUserId: string,
  input: { role?: AdminRole; note?: string | null },
  req?: Request,
): Promise<AdminDirectoryEntry> {
  if (!UUID_RE.test(targetUserId)) {
    throw new AppError("INVALID_USER_ID", "Mã quản trị viên không hợp lệ.", 400);
  }

  const { data: rows } = await adminClient
    .from("admin_users")
    .select("user_id, role, note, created_at");

  const allAdmins = (rows ?? []) as Array<{
    user_id: string;
    role: AdminRole;
    note: string | null;
    created_at: string;
  }>;
  const target = allAdmins.find((a) => a.user_id.toLowerCase() === targetUserId.toLowerCase());
  if (!target) {
    throw new AppError("ADMIN_NOT_FOUND", "Không tìm thấy quản trị viên này.", 404);
  }

  const superAdminCount = allAdmins.filter((a) => a.role === "super_admin").length;
  const nextRole = input.role ?? target.role;
  const check = canMutateAdminRole({
    actorUserId: actor.userId,
    actorRole: actor.role,
    targetUserId: target.user_id,
    targetCurrentRole: target.role,
    action: "update_role",
    nextRole,
    remainingSuperAdminCount: superAdminCount,
  });
  if (!check.allowed) {
    throw new AppError(check.code, check.message, 403);
  }

  const nextNote =
    input.note !== undefined ? input.note?.trim().slice(0, 160) || null : target.note;

  const { error } = await adminClient
    .from("admin_users")
    .update({
      role: nextRole,
      note: nextNote,
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", target.user_id);

  if (error) {
    throw new AppError("ADMIN_UPDATE_FAILED", "Không thể cập nhật vai trò quản trị viên.", 500);
  }

  await recordAdminAuditLog(adminClient, {
    actorUserId: actor.userId,
    actorEmail: actor.email,
    action: "admin.update_role",
    targetType: "admin_user",
    targetId: target.user_id,
    metadata: { prevRole: target.role, nextRole, note: nextNote },
    req,
  });

  const { data: profile } = await adminClient
    .from("profiles")
    .select("display_name, email")
    .eq("id", target.user_id)
    .maybeSingle();

  const p = profile as { display_name?: string | null; email?: string | null } | null;
  return {
    userId: target.user_id,
    role: nextRole,
    note: nextNote,
    displayName: p?.display_name?.trim() || "Chưa đặt tên",
    email: p?.email?.trim() || "",
    hasEnvKey: getAdminUserIds().has(target.user_id.toLowerCase()),
    createdAt: target.created_at,
  };
}

export async function revokeAdminAccess(
  adminClient: AdminClient,
  actor: AdminSession,
  targetUserId: string,
  req?: Request,
): Promise<{ revokedUserId: string }> {
  if (!UUID_RE.test(targetUserId)) {
    throw new AppError("INVALID_USER_ID", "Mã quản trị viên không hợp lệ.", 400);
  }

  const { data: rows } = await adminClient.from("admin_users").select("user_id, role");
  const allAdmins = (rows ?? []) as Array<{ user_id: string; role: AdminRole }>;
  const target = allAdmins.find((a) => a.user_id.toLowerCase() === targetUserId.toLowerCase());
  if (!target) {
    throw new AppError("ADMIN_NOT_FOUND", "Không tìm thấy quản trị viên này.", 404);
  }

  const superAdminCount = allAdmins.filter((a) => a.role === "super_admin").length;
  const check = canMutateAdminRole({
    actorUserId: actor.userId,
    actorRole: actor.role,
    targetUserId: target.user_id,
    targetCurrentRole: target.role,
    action: "revoke",
    remainingSuperAdminCount: superAdminCount,
  });
  if (!check.allowed) {
    throw new AppError(check.code, check.message, 403);
  }

  const { error } = await adminClient
    .from("admin_users")
    .delete()
    .eq("user_id", target.user_id);

  if (error) {
    throw new AppError("ADMIN_REVOKE_FAILED", "Không thể thu hồi quyền quản trị viên.", 500);
  }

  await recordAdminAuditLog(adminClient, {
    actorUserId: actor.userId,
    actorEmail: actor.email,
    action: "admin.revoke",
    targetType: "admin_user",
    targetId: target.user_id,
    metadata: { prevRole: target.role },
    req,
  });

  return { revokedUserId: target.user_id };
}


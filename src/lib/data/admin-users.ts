import { AppError } from "@/lib/data/repository";
import { AVATAR_URL_TTL, POST_PHOTO_URL_TTL } from "@/lib/data/supabase/mappers";
import {
  buildKeysetCursorFilter,
  clampPageLimit,
  decodeTimeIdCursor,
  encodeTimeIdCursor,
  sanitizeSearchToken,
} from "@/lib/domain/pagination";
import type { AuthProvider, PaginatedResult } from "@/lib/domain/types";
import { getSiteUrl } from "@/lib/env";
import {
  invalidatePublicCaches,
  invalidateUserBanCache,
  invalidateUserProfileCache,
  setCachedUserBanState,
} from "@/lib/redis/app-cache";
import {
  type AdminRole,
  type AdminSession,
  recordAdminAuditLog,
} from "@/lib/security/admin-auth";
import { runInBackground } from "@/lib/server/background";
import {
  createPresignedR2Url,
  deleteObjectFromR2,
  deleteObjectsFromR2InBatches,
} from "@/lib/storage/r2";
import type { createSupabaseAdminClient } from "@/lib/supabase/admin";

type AdminClient = ReturnType<typeof createSupabaseAdminClient>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PERMANENT_BAN_MS = 100 * 365 * 24 * 60 * 60 * 1000;

export interface AdminUserListItem {
  id: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  hasCustomAvatar: boolean;
  authProvider: AuthProvider;
  isAdmin: boolean;
  adminRole: AdminRole | null;
  bannedUntil: string | null;
  banReason: string | null;
  isBanned: boolean;
  deletedAt: string | null;
  deletedBy: string | null;
  isDeleted: boolean;
  roomsCreatedCount: number;
  roomsJoinedCount: number;
  photoCount: number;
  commentCount: number;
  createdAt: string;
}

export interface AdminUsersPageResult extends PaginatedResult<AdminUserListItem> {
  banColumnsReady: boolean;
}

export interface AdminUserDetailDto {
  user: AdminUserListItem & {
    emailConfirmedAt: string | null;
    lastSignInAt: string | null;
    banColumnsReady: boolean;
  };
  ownedRooms: Array<{
    id: string;
    name: string;
    visibility: string;
    expiresAt: string;
    deletedAt: string | null;
    isDeleted: boolean;
    createdAt: string;
  }>;
  joinedRooms: Array<{
    id: string;
    name: string;
    role: string;
    joinedAt: string;
  }>;
  recentPhotos: Array<{
    id: string;
    groupId: string;
    caption: string | null;
    thumbnailUrl: string;
    createdAt: string;
  }>;
  recentComments: Array<{
    id: string;
    groupId: string;
    content: string;
    createdAt: string;
  }>;
}

function isMissingBanColumnError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return (
    err.code === "42703" ||
    Boolean(err.message && /banned_until|ban_reason|banned_by|deleted_at|deleted_by/i.test(err.message))
  );
}

function isCurrentlyBanned(bannedUntil: string | null | undefined): boolean {
  if (!bannedUntil) return false;
  const ms = new Date(bannedUntil).getTime();
  return Number.isFinite(ms) && ms > Date.now();
}

export async function listAdminUsers(
  adminClient: AdminClient,
  options: {
    q?: string | null;
    provider?: "all" | "email" | "google";
    status?: "all" | "active" | "banned" | "admin" | "deleted";
    cursor?: string | null;
    limit?: number;
  } = {},
): Promise<AdminUsersPageResult> {
  const limit = clampPageLimit(options.limit, 24, 50);
  const { data: adminRowsData } = await adminClient
    .from("admin_users")
    .select("user_id, role");

  const adminRoleMap = new Map<string, AdminRole>(
    ((adminRowsData ?? []) as Array<{ user_id: string; role: AdminRole }>).map((a) => [
      a.user_id,
      a.role,
    ]),
  );

  const runQuery = async (withBanCols: boolean) => {
    const selectCols = withBanCols
      ? "id, email, display_name, avatar_key, default_avatar_key, auth_provider, banned_until, ban_reason, deleted_at, deleted_by, created_at"
      : "id, email, display_name, avatar_key, default_avatar_key, auth_provider, created_at";

    let query = adminClient.from("profiles").select(selectCols);

    if (options.provider === "email" || options.provider === "google") {
      query = query.eq("auth_provider", options.provider);
    }

    if (withBanCols && options.status === "deleted") {
      query = query.not("deleted_at", "is", null);
    } else if (withBanCols) {
      query = query.is("deleted_at", null);
    }

    if (options.status === "admin") {
      const adminIds = Array.from(adminRoleMap.keys());
      if (adminIds.length === 0) {
        return { data: [], error: null, emptyByFilter: true };
      }
      query = query.in("id", adminIds);
    } else if (withBanCols && options.status === "banned") {
      query = query.gt("banned_until", new Date().toISOString());
    } else if (withBanCols && options.status === "active") {
      query = query.or(`banned_until.is.null,banned_until.lte."${new Date().toISOString()}"`);
    }

    const rawQ = options.q?.trim() ?? "";
    if (rawQ) {
      if (UUID_RE.test(rawQ)) {
        query = query.eq("id", rawQ);
      } else {
        const token = sanitizeSearchToken(rawQ);
        if (token) {
          query = query.or(`display_name.ilike.%${token}%,email.ilike.%${token}%`);
        }
      }
    }

    const cursor = decodeTimeIdCursor(options.cursor);
    if (cursor) {
      query = query.or(buildKeysetCursorFilter(cursor));
    }

    const res = await query
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(limit + 1);

    return { data: res.data, error: res.error, emptyByFilter: false };
  };

  let banColumnsReady = true;
  let result = await runQuery(true);
  if (result.error && isMissingBanColumnError(result.error)) {
    banColumnsReady = false;
    result = await runQuery(false);
  }

  if (result.error) {
    throw new AppError("ADMIN_USERS_QUERY_FAILED", "Không thể tải danh sách người dùng.", 500);
  }

  if (result.emptyByFilter) {
    return { items: [], nextCursor: null, hasMore: false, banColumnsReady };
  }

  const rawRows = (result.data ?? []) as unknown as Array<{
    id: string;
    email: string | null;
    display_name: string | null;
    avatar_key: string | null;
    default_avatar_key: string | null;
    auth_provider: string | null;
    banned_until?: string | null;
    ban_reason?: string | null;
    deleted_at?: string | null;
    deleted_by?: string | null;
    created_at: string;
  }>;

  const hasMore = rawRows.length > limit;
  const pageRows = hasMore ? rawRows.slice(0, limit) : rawRows;
  const lastRow = pageRows[pageRows.length - 1];
  const nextCursor =
    hasMore && lastRow ? encodeTimeIdCursor(lastRow.created_at, lastRow.id) : null;

  if (pageRows.length === 0) {
    return { items: [], nextCursor: null, hasMore: false, banColumnsReady };
  }

  const userIds = pageRows.map((u) => u.id);
  const [createdRoomsRes, joinedRoomsRes, photosRes, commentsRes, avatarUrls] =
    await Promise.all([
      adminClient.from("groups").select("created_by").in("created_by", userIds),
      adminClient.from("group_members").select("user_id").in("user_id", userIds),
      adminClient.from("lunch_photos").select("uploaded_by").in("uploaded_by", userIds),
      adminClient.from("room_comments").select("user_id").in("user_id", userIds),
      Promise.all(
        pageRows.map((u) =>
          u.avatar_key
            ? createPresignedR2Url(u.avatar_key, AVATAR_URL_TTL).catch(() => "")
            : Promise.resolve(""),
        ),
      ),
    ]);

  const countBy = (rows: Array<Record<string, unknown>> | null, key: string) => {
    const map = new Map<string, number>();
    for (const r of rows ?? []) {
      const id = String(r[key] ?? "");
      if (!id) continue;
      map.set(id, (map.get(id) ?? 0) + 1);
    }
    return map;
  };

  const createdMap = countBy(createdRoomsRes.data as Array<Record<string, unknown>> | null, "created_by");
  const joinedMap = countBy(joinedRoomsRes.data as Array<Record<string, unknown>> | null, "user_id");
  const photoMap = countBy(photosRes.data as Array<Record<string, unknown>> | null, "uploaded_by");
  const commentMap = countBy(commentsRes.data as Array<Record<string, unknown>> | null, "user_id");

  const items: AdminUserListItem[] = pageRows.map((u, idx) => {
    const adminRole = adminRoleMap.get(u.id) ?? null;
    const bannedUntil = u.banned_until ?? null;
    return {
      id: u.id,
      email: u.email?.trim() || "",
      displayName: u.display_name?.trim() || "Chưa đặt tên",
      avatarUrl: avatarUrls[idx] || null,
      hasCustomAvatar: Boolean(u.avatar_key && u.avatar_key !== u.default_avatar_key),
      authProvider: u.auth_provider === "google" ? "google" : "email",
      isAdmin: adminRole !== null,
      adminRole,
      bannedUntil,
      banReason: u.ban_reason ?? null,
      isBanned: isCurrentlyBanned(bannedUntil),
      deletedAt: u.deleted_at ?? null,
      deletedBy: u.deleted_by ?? null,
      isDeleted: Boolean(u.deleted_at),
      roomsCreatedCount: createdMap.get(u.id) ?? 0,
      roomsJoinedCount: joinedMap.get(u.id) ?? 0,
      photoCount: photoMap.get(u.id) ?? 0,
      commentCount: commentMap.get(u.id) ?? 0,
      createdAt: u.created_at,
    };
  });

  return { items, nextCursor, hasMore, banColumnsReady };
}

export async function getAdminUserDetail(
  adminClient: AdminClient,
  userId: string,
): Promise<AdminUserDetailDto> {
  if (!UUID_RE.test(userId)) {
    throw new AppError("INVALID_USER_ID", "Mã người dùng không hợp lệ.", 400);
  }

  let banColumnsReady = true;
  let profileRes = await adminClient
    .from("profiles")
    .select(
      "id, email, display_name, avatar_key, default_avatar_key, auth_provider, banned_until, ban_reason, deleted_at, deleted_by, created_at",
    )
    .eq("id", userId)
    .maybeSingle();

  if (profileRes.error && isMissingBanColumnError(profileRes.error)) {
    banColumnsReady = false;
    profileRes = await adminClient
      .from("profiles")
      .select("id, email, display_name, avatar_key, default_avatar_key, auth_provider, created_at")
      .eq("id", userId)
      .maybeSingle();
  }

  if (profileRes.error || !profileRes.data) {
    throw new AppError("USER_NOT_FOUND", "Không tìm thấy người dùng.", 404);
  }

  const p = profileRes.data as unknown as {
    id: string;
    email: string | null;
    display_name: string | null;
    avatar_key: string | null;
    default_avatar_key: string | null;
    auth_provider: string | null;
    banned_until?: string | null;
    ban_reason?: string | null;
    deleted_at?: string | null;
    deleted_by?: string | null;
    created_at: string;
  };

  const [
    authUserRes,
    adminRowRes,
    ownedRoomsRes,
    joinedRoomsRes,
    photosRes,
    commentsRes,
    avatarUrl,
  ] = await Promise.all([
    adminClient.auth.admin.getUserById(userId).catch(() => ({ data: { user: null } })),
    adminClient.from("admin_users").select("role").eq("user_id", userId).maybeSingle(),
    adminClient
      .from("groups")
      .select("id, name, visibility, expires_at, deleted_at, created_at")
      .eq("created_by", userId)
      .order("created_at", { ascending: false })
      .limit(20),
    adminClient
      .from("group_members")
      .select("role, joined_at, groups(id, name)")
      .eq("user_id", userId)
      .order("joined_at", { ascending: false })
      .limit(20),
    adminClient
      .from("lunch_photos")
      .select("id, group_id, caption, storage_path, thumbnail_storage_path, created_at")
      .eq("uploaded_by", userId)
      .order("created_at", { ascending: false })
      .limit(12),
    adminClient
      .from("room_comments")
      .select("id, group_id, content, created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(12),
    p.avatar_key
      ? createPresignedR2Url(p.avatar_key, AVATAR_URL_TTL).catch(() => "")
      : Promise.resolve(""),
  ]);

  const photoRows = (photosRes.data ?? []) as Array<{
    id: string;
    group_id: string;
    caption: string | null;
    storage_path: string;
    thumbnail_storage_path: string | null;
    created_at: string;
  }>;

  const photoUrls = await Promise.all(
    photoRows.map((ph) =>
      createPresignedR2Url(ph.thumbnail_storage_path || ph.storage_path, POST_PHOTO_URL_TTL).catch(
        () => "",
      ),
    ),
  );

  const authUser = authUserRes.data?.user ?? null;
  const adminRole = (adminRowRes.data as { role?: AdminRole } | null)?.role ?? null;
  const bannedUntil = p.banned_until ?? authUser?.banned_until ?? null;

  const joinedRows = (joinedRoomsRes.data ?? []) as unknown as Array<{
    role: string;
    joined_at: string;
    groups: { id: string; name: string } | Array<{ id: string; name: string }> | null;
  }>;

  return {
    user: {
      id: p.id,
      email: p.email?.trim() || authUser?.email || "",
      displayName: p.display_name?.trim() || "Chưa đặt tên",
      avatarUrl: avatarUrl || null,
      hasCustomAvatar: Boolean(p.avatar_key && p.avatar_key !== p.default_avatar_key),
      authProvider: p.auth_provider === "google" ? "google" : "email",
      isAdmin: adminRole !== null,
      adminRole,
      bannedUntil,
      banReason: p.ban_reason ?? null,
      isBanned: isCurrentlyBanned(bannedUntil),
      deletedAt: p.deleted_at ?? null,
      deletedBy: p.deleted_by ?? null,
      isDeleted: Boolean(p.deleted_at),
      roomsCreatedCount: (ownedRoomsRes.data ?? []).length,
      roomsJoinedCount: joinedRows.length,
      photoCount: photoRows.length,
      commentCount: (commentsRes.data ?? []).length,
      createdAt: p.created_at,
      emailConfirmedAt: authUser?.email_confirmed_at ?? null,
      lastSignInAt: authUser?.last_sign_in_at ?? null,
      banColumnsReady,
    },
    ownedRooms: ((ownedRoomsRes.data ?? []) as Array<{
      id: string;
      name: string;
      visibility: string;
      expires_at: string;
      deleted_at?: string | null;
      created_at: string;
    }>).map((r) => ({
      id: r.id,
      name: r.name,
      visibility: r.visibility,
      expiresAt: r.expires_at,
      deletedAt: r.deleted_at ?? null,
      isDeleted: Boolean(r.deleted_at),
      createdAt: r.created_at,
    })),
    joinedRooms: joinedRows
      .map((j) => {
        const g = Array.isArray(j.groups) ? j.groups[0] : j.groups;
        if (!g) return null;
        return {
          id: g.id,
          name: g.name,
          role: j.role,
          joinedAt: j.joined_at,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null),
    recentPhotos: photoRows.map((ph, idx) => ({
      id: ph.id,
      groupId: ph.group_id,
      caption: ph.caption,
      thumbnailUrl: photoUrls[idx] || "",
      createdAt: ph.created_at,
    })),
    recentComments: ((commentsRes.data ?? []) as Array<{
      id: string;
      group_id: string;
      content: string;
      created_at: string;
    }>).map((c) => ({
      id: c.id,
      groupId: c.group_id,
      content: c.content,
      createdAt: c.created_at,
    })),
  };
}

async function assertNotSelfOrActiveAdmin(
  adminClient: AdminClient,
  actor: AdminSession,
  targetUserId: string,
  actionVerb: string,
) {
  if (actor.userId.toLowerCase() === targetUserId.toLowerCase()) {
    throw new AppError("CANNOT_TARGET_SELF", `Không thể tự ${actionVerb} tài khoản của chính mình.`, 400);
  }
  const { data: adminRow } = await adminClient
    .from("admin_users")
    .select("user_id")
    .eq("user_id", targetUserId)
    .maybeSingle();
  if (adminRow) {
    throw new AppError(
      "CANNOT_TARGET_ADMIN",
      `Không thể ${actionVerb} tài khoản đang là Admin. Vui lòng thu hồi quyền Admin trước.`,
      403,
    );
  }
}

export async function banAdminUser(
  adminClient: AdminClient,
  actor: AdminSession,
  targetUserId: string,
  input: { durationHours?: number | null; permanent?: boolean; reason?: string | null },
  req?: Request,
): Promise<AdminUserDetailDto> {
  if (!UUID_RE.test(targetUserId)) {
    throw new AppError("INVALID_USER_ID", "Mã người dùng không hợp lệ.", 400);
  }
  await assertNotSelfOrActiveAdmin(adminClient, actor, targetUserId, "khóa");

  const isPermanent = Boolean(input.permanent);
  const hours = isPermanent ? 876_000 : Math.max(1, Math.min(8760, Math.floor(input.durationHours ?? 24)));
  const bannedUntilIso = new Date(
    Date.now() + (isPermanent ? PERMANENT_BAN_MS : hours * 3600_000),
  ).toISOString();
  const reason = input.reason?.trim().slice(0, 240) || null;

  const { error: authErr } = await adminClient.auth.admin.updateUserById(targetUserId, {
    ban_duration: `${hours}h`,
  });
  if (authErr) {
    throw new AppError("USER_BAN_FAILED", "Không thể khóa tài khoản trên Supabase Auth.", 500);
  }

  const { error: profileErr } = await adminClient
    .from("profiles")
    .update({
      banned_until: bannedUntilIso,
      ban_reason: reason,
      banned_by: actor.userId,
      updated_at: new Date().toISOString(),
    })
    .eq("id", targetUserId);

  if (profileErr && !isMissingBanColumnError(profileErr)) {
    throw new AppError("USER_BAN_PROFILE_FAILED", "Đã khóa Auth nhưng lỗi lưu trạng thái hồ sơ.", 500);
  }

  await Promise.all([
    setCachedUserBanState(targetUserId, { bannedUntil: bannedUntilIso, reason }),
    invalidateUserProfileCache(targetUserId),
    recordAdminAuditLog(adminClient, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: "user.ban",
      targetType: "user",
      targetId: targetUserId,
      metadata: { permanent: isPermanent, durationHours: isPermanent ? null : hours, reason },
      req,
    }),
  ]);

  return getAdminUserDetail(adminClient, targetUserId);
}

export async function unbanAdminUser(
  adminClient: AdminClient,
  actor: AdminSession,
  targetUserId: string,
  req?: Request,
): Promise<AdminUserDetailDto> {
  if (!UUID_RE.test(targetUserId)) {
    throw new AppError("INVALID_USER_ID", "Mã người dùng không hợp lệ.", 400);
  }

  const { error: authErr } = await adminClient.auth.admin.updateUserById(targetUserId, {
    ban_duration: "none",
  });
  if (authErr) {
    throw new AppError("USER_UNBAN_FAILED", "Không thể mở khóa tài khoản trên Supabase Auth.", 500);
  }

  const { error: profileErr } = await adminClient
    .from("profiles")
    .update({
      banned_until: null,
      ban_reason: null,
      banned_by: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", targetUserId);

  if (profileErr && !isMissingBanColumnError(profileErr)) {
    throw new AppError("USER_UNBAN_PROFILE_FAILED", "Không thể xóa trạng thái khóa trên hồ sơ.", 500);
  }

  await Promise.all([
    invalidateUserBanCache(targetUserId),
    invalidateUserProfileCache(targetUserId),
    recordAdminAuditLog(adminClient, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: "user.unban",
      targetType: "user",
      targetId: targetUserId,
      req,
    }),
  ]);

  return getAdminUserDetail(adminClient, targetUserId);
}

export async function updateAdminUserProfile(
  adminClient: AdminClient,
  actor: AdminSession,
  targetUserId: string,
  input: { displayName?: string; removeAvatar?: boolean },
  req?: Request,
): Promise<AdminUserDetailDto> {
  if (!UUID_RE.test(targetUserId)) {
    throw new AppError("INVALID_USER_ID", "Mã người dùng không hợp lệ.", 400);
  }

  const { data: existing } = await adminClient
    .from("profiles")
    .select("avatar_key, default_avatar_key")
    .eq("id", targetUserId)
    .maybeSingle();

  if (!existing) {
    throw new AppError("USER_NOT_FOUND", "Không tìm thấy người dùng.", 404);
  }

  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  const keysToDelete: string[] = [];

  if (input.displayName !== undefined) {
    const trimmed = input.displayName.trim();
    if (trimmed.length < 1 || trimmed.length > 50) {
      throw new AppError("INVALID_NAME", "Tên hiển thị cần từ 1 đến 50 ký tự.", 400);
    }
    patch.display_name = trimmed;
  }

  if (input.removeAvatar) {
    const row = existing as { avatar_key?: string | null; default_avatar_key?: string | null };
    if (row.avatar_key) keysToDelete.push(row.avatar_key);
    if (row.default_avatar_key) keysToDelete.push(row.default_avatar_key);
    patch.avatar_key = null;
    patch.default_avatar_key = null;
  }

  const { error } = await adminClient.from("profiles").update(patch).eq("id", targetUserId);
  if (error) {
    throw new AppError("USER_UPDATE_FAILED", "Không thể cập nhật hồ sơ người dùng.", 500);
  }

  if (keysToDelete.length > 0) {
    runInBackground(() => deleteObjectsFromR2InBatches(keysToDelete, 2));
  }

  await Promise.all([
    invalidateUserProfileCache(targetUserId),
    invalidatePublicCaches({ lobby: true, feed: true }),
    recordAdminAuditLog(adminClient, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: input.removeAvatar ? "user.avatar.remove" : "user.profile.update",
      targetType: "user",
      targetId: targetUserId,
      metadata: {
        displayNameUpdated: input.displayName !== undefined,
        removeAvatar: Boolean(input.removeAvatar),
      },
      req,
    }),
  ]);

  return getAdminUserDetail(adminClient, targetUserId);
}

export async function runAdminUserAuthAction(
  adminClient: AdminClient,
  actor: AdminSession,
  targetUserId: string,
  action: "verify_email" | "generate_reset_link" | "signout_all",
  req?: Request,
): Promise<{ message: string; recoveryLink?: string }> {
  if (!UUID_RE.test(targetUserId)) {
    throw new AppError("INVALID_USER_ID", "Mã người dùng không hợp lệ.", 400);
  }

  const { data: authData, error: getErr } = await adminClient.auth.admin.getUserById(targetUserId);
  if (getErr || !authData.user) {
    throw new AppError("USER_NOT_FOUND", "Không tìm thấy tài khoản Auth của người dùng.", 404);
  }

  const authUser = authData.user;
  const authProvider = (authUser.user_metadata as { auth_provider?: string } | undefined)
    ?.auth_provider;

  if (action === "verify_email") {
    const prevMeta = (authUser.user_metadata ?? {}) as Record<string, unknown>;
    const { error } = await adminClient.auth.admin.updateUserById(targetUserId, {
      email_confirm: true,
      user_metadata: { ...prevMeta, email_verified: true },
    });
    if (error) {
      throw new AppError("VERIFY_EMAIL_FAILED", "Không thể xác minh email thủ công.", 500);
    }
    await recordAdminAuditLog(adminClient, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: "user.email.verify",
      targetType: "user",
      targetId: targetUserId,
      req,
    });
    return { message: "Đã xác minh email thủ công thành công." };
  }

  if (action === "generate_reset_link") {
    if (authProvider === "google") {
      throw new AppError(
        "OAUTH_ACCOUNT_NO_PASSWORD",
        "Tài khoản Google không dùng mật khẩu riêng để đặt lại.",
        400,
      );
    }
    if (!authUser.email) {
      throw new AppError("EMAIL_MISSING", "Tài khoản này chưa có email đăng nhập.", 400);
    }
    const baseUrl = getSiteUrl().replace(/\/+$/, "");
    const { data: linkData, error: linkErr } = await adminClient.auth.admin.generateLink({
      type: "recovery",
      email: authUser.email,
      options: {
        redirectTo: `${baseUrl}/auth/callback?next=${encodeURIComponent("/login?mode=reset")}`,
      },
    });
    const actionLink = linkData.properties?.action_link;
    if (linkErr || !actionLink) {
      throw new AppError("RESET_LINK_FAILED", "Không thể tạo link đặt lại mật khẩu.", 500);
    }
    await recordAdminAuditLog(adminClient, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: "user.password.reset_link",
      targetType: "user",
      targetId: targetUserId,
      // Tuyệt đối không lưu token/link bí mật vào audit metadata
      req,
    });
    return {
      message: "Đã tạo link đặt lại mật khẩu. Sao chép gửi riêng cho người dùng.",
      recoveryLink: actionLink,
    };
  }

  // signout_all: xóa cache profile/ban và vô hiệu hóa ngắn hạn trên Auth để buộc làm mới phiên
  await assertNotSelfOrActiveAdmin(adminClient, actor, targetUserId, "ép đăng xuất");
  await Promise.all([
    invalidateUserProfileCache(targetUserId),
    invalidateUserBanCache(targetUserId),
  ]);
  await adminClient.auth.admin.updateUserById(targetUserId, { ban_duration: "1s" }).catch(() => {});

  await recordAdminAuditLog(adminClient, {
    actorUserId: actor.userId,
    actorEmail: actor.email,
    action: "user.sessions.signout",
    targetType: "user",
    targetId: targetUserId,
    req,
  });
  return {
    message:
      "Đã xóa cache và gửi tín hiệu vô hiệu phiên. Nếu cần chặn truy cập tức thì 100%, hãy dùng Khóa tài khoản.",
  };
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

  const [{ data: profileRow }, { data: ownedGroups }] = await Promise.all([
    adminClient
      .from("profiles")
      .select("email, display_name, deleted_at")
      .eq("id", targetUserId)
      .maybeSingle(),
    adminClient
      .from("groups")
      .select("id")
      .eq("created_by", targetUserId)
      .is("deleted_at", null),
  ]);

  if (!profileRow) {
    throw new AppError("USER_NOT_FOUND", "Không tìm thấy người dùng cần xóa.", 404);
  }

  const ownedList = (ownedGroups ?? []) as Array<{ id: string }>;
  if (ownedList.length > 0 && !options.deleteOwnedRooms) {
    throw new AppError(
      "USER_OWNS_ROOMS",
      `Người dùng này đang làm chủ ${ownedList.length} phòng hoạt động. Hãy bật tùy chọn "Đưa kèm các phòng đang sở hữu vào thùng rác" để xác nhận.`,
      409,
    );
  }

  const nowIso = new Date().toISOString();
  const permanentIso = new Date(Date.now() + PERMANENT_BAN_MS).toISOString();
  const p = profileRow as { email?: string | null; display_name?: string | null };

  if (ownedList.length > 0) {
    const ownedIds = ownedList.map((g) => g.id);
    const { error: delGroupsErr } = await adminClient
      .from("groups")
      .update({ deleted_at: nowIso, deleted_by: actor.userId, updated_at: nowIso })
      .in("id", ownedIds)
      .is("deleted_at", null);
    if (delGroupsErr) {
      throw new AppError("USER_ROOMS_DELETE_FAILED", "Không thể đưa các phòng của người dùng vào thùng rác.", 500);
    }
  }

  const { error: updateErr } = await adminClient
    .from("profiles")
    .update({
      deleted_at: nowIso,
      deleted_by: actor.userId,
      banned_until: permanentIso,
      ban_reason: "Tài khoản đã bị xóa",
      banned_by: actor.userId,
      updated_at: nowIso,
    })
    .eq("id", targetUserId);

  if (updateErr) {
    throw new AppError(
      "USER_DELETE_FAILED",
      "Không thể xóa mềm tài khoản. Hãy chắc chắn đã chạy migration 0019 trên Supabase.",
      500,
    );
  }

  await adminClient.auth.admin
    .updateUserById(targetUserId, { ban_duration: "876000h" })
    .catch(() => {});
  await adminClient.auth.admin.signOut(targetUserId, "global").catch(() => {});

  await Promise.all([
    setCachedUserBanState(targetUserId, {
      bannedUntil: permanentIso,
      reason: "Tài khoản đã bị xóa",
      deletedAt: nowIso,
    }),
    invalidateUserProfileCache(targetUserId),
    invalidatePublicCaches({ lobby: true, feed: true }),
    recordAdminAuditLog(adminClient, {
      actorUserId: actor.userId,
      actorEmail: actor.email,
      action: "user.soft_delete",
      targetType: "user",
      targetId: targetUserId,
      metadata: {
        email: p.email ?? null,
        displayName: p.display_name ?? null,
        deletedRoomsCount: ownedList.length,
      },
      req,
    }),
  ]);

  return { deletedUserId: targetUserId, deletedRoomsCount: ownedList.length };
}

export async function restoreAdminUser(
  adminClient: AdminClient,
  actor: AdminSession,
  targetUserId: string,
  options: { restoreOwnedRooms?: boolean } = {},
  req?: Request,
): Promise<AdminUserDetailDto> {
  if (!UUID_RE.test(targetUserId)) {
    throw new AppError("INVALID_USER_ID", "Mã người dùng không hợp lệ.", 400);
  }

  const { data: profileRow } = await adminClient
    .from("profiles")
    .select("email, display_name, deleted_at")
    .eq("id", targetUserId)
    .maybeSingle();

  if (!profileRow) {
    throw new AppError("USER_NOT_FOUND", "Không tìm thấy người dùng cần khôi phục.", 404);
  }

  const nowIso = new Date().toISOString();
  const { error: updateErr } = await adminClient
    .from("profiles")
    .update({
      deleted_at: null,
      deleted_by: null,
      banned_until: null,
      ban_reason: null,
      banned_by: null,
      updated_at: nowIso,
    })
    .eq("id", targetUserId);

  if (updateErr) {
    throw new AppError("USER_RESTORE_FAILED", "Không thể khôi phục tài khoản.", 500);
  }

  await adminClient.auth.admin
    .updateUserById(targetUserId, { ban_duration: "none" })
    .catch(() => {});

  let restoredRoomsCount = 0;
  if (options.restoreOwnedRooms) {
    const { data: restoredRooms } = await adminClient
      .from("groups")
      .update({ deleted_at: null, deleted_by: null, updated_at: nowIso })
      .eq("created_by", targetUserId)
      .not("deleted_at", "is", null)
      .select("id");
    restoredRoomsCount = (restoredRooms ?? []).length;
  }

  const p = profileRow as { email?: string | null; display_name?: string | null };
  await Promise.all([
    invalidateUserBanCache(targetUserId),
    invalidateUserProfileCache(targetUserId),
    invalidatePublicCaches({ lobby: true, feed: true }),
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
      },
      req,
    }),
  ]);

  return getAdminUserDetail(adminClient, targetUserId);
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

  const [{ data: profileRow }, { data: ownedGroups }, { data: userPhotos }] = await Promise.all([
    adminClient
      .from("profiles")
      .select("email, display_name, avatar_key, default_avatar_key")
      .eq("id", targetUserId)
      .maybeSingle(),
    adminClient
      .from("groups")
      .select("id, cover_storage_path")
      .eq("created_by", targetUserId),
    adminClient
      .from("lunch_photos")
      .select("storage_path, thumbnail_storage_path")
      .eq("uploaded_by", targetUserId),
  ]);

  if (!profileRow) {
    throw new AppError("USER_NOT_FOUND", "Không tìm thấy người dùng cần xóa.", 404);
  }

  const ownedList = (ownedGroups ?? []) as Array<{ id: string; cover_storage_path: string | null }>;
  if (ownedList.length > 0 && !options.deleteOwnedRooms) {
    throw new AppError(
      "USER_OWNS_ROOMS",
      `Người dùng này đang làm chủ ${ownedList.length} phòng. Hãy bật tùy chọn "Xóa kèm các phòng đang sở hữu" để xác nhận.`,
      409,
    );
  }

  const r2Keys = new Set<string>();
  const p = profileRow as {
    email?: string | null;
    display_name?: string | null;
    avatar_key?: string | null;
    default_avatar_key?: string | null;
  };
  if (p.avatar_key) r2Keys.add(p.avatar_key);
  if (p.default_avatar_key) r2Keys.add(p.default_avatar_key);

  for (const ph of (userPhotos ?? []) as Array<{
    storage_path?: string | null;
    thumbnail_storage_path?: string | null;
  }>) {
    if (ph.storage_path) r2Keys.add(ph.storage_path);
    if (ph.thumbnail_storage_path) r2Keys.add(ph.thumbnail_storage_path);
  }

  if (ownedList.length > 0) {
    const ownedIds = ownedList.map((g) => g.id);
    for (const g of ownedList) {
      if (g.cover_storage_path) r2Keys.add(g.cover_storage_path);
    }
    const { data: roomPhotos } = await adminClient
      .from("lunch_photos")
      .select("storage_path, thumbnail_storage_path")
      .in("group_id", ownedIds);
    for (const ph of (roomPhotos ?? []) as Array<{
      storage_path?: string | null;
      thumbnail_storage_path?: string | null;
    }>) {
      if (ph.storage_path) r2Keys.add(ph.storage_path);
      if (ph.thumbnail_storage_path) r2Keys.add(ph.thumbnail_storage_path);
    }

    const { error: delGroupsErr } = await adminClient.from("groups").delete().in("id", ownedIds);
    if (delGroupsErr) {
      throw new AppError("USER_ROOMS_DELETE_FAILED", "Không thể xóa các phòng của người dùng.", 500);
    }
  }

  const { error: delAuthErr } = await adminClient.auth.admin.deleteUser(targetUserId);
  if (delAuthErr) {
    throw new AppError(
      "USER_DELETE_FAILED",
      "Không thể xóa vĩnh viễn tài khoản. Nếu chưa chạy migration 0017, một số khóa ngoại cũ có thể đang chặn thao tác này.",
      500,
    );
  }

  if (r2Keys.size > 0) {
    const keys = Array.from(r2Keys);
    runInBackground(() => deleteObjectsFromR2InBatches(keys, 10));
  }

  if (p.avatar_key && r2Keys.size === 0) {
    runInBackground(() => deleteObjectFromR2(p.avatar_key!).catch(() => {}));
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
        deletedRoomsCount: ownedList.length,
        r2KeysQueued: r2Keys.size,
      },
      req,
    }),
  ]);

  return { deletedUserId: targetUserId, deletedRoomsCount: ownedList.length };
}


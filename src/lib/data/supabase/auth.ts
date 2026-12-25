import { sanitizeAndCompressAvatar } from "../../domain/image-sanitizer";
import type { Profile } from "../../domain/types";
import { isSupabaseConfigured } from "../../env";
import { invalidatePublicCaches, invalidateUserProfileCache } from "../../redis/app-cache";
import { verifyAdminDualKey } from "../../security/admin-auth";
import { formatBanMessage, getUserBanState } from "../../security/user-ban";
import {
  buildAvatarObjectKey,
  createPresignedR2Url,
  deleteObjectFromR2,
  uploadBufferToR2,
} from "../../storage/r2";
import { createSupabaseServerClient } from "../../supabase/server";
import {
  extractUserAuthProvider,
  extractUserContactEmail,
} from "../../supabase/user-identity";
import {
  AppError,
  type LoginResult,
  type RealtimeTokenResult,
  type RegisterInput,
  type RegisterResult,
} from "../repository";
import type { SupabaseRepoContext } from "./context";
import { AVATAR_URL_TTL, computeAvatarFlags, mapRpcError } from "./mappers";

function mapProfileRow(
  user: Parameters<typeof extractUserContactEmail>[0] &
    Parameters<typeof extractUserAuthProvider>[0],
  row: {
    id: string;
    email?: string | null;
    display_name?: string | null;
    avatar_key?: string | null;
    default_avatar_key?: string | null;
    auth_provider?: string | null;
    created_at: string;
  },
  avatarUrl: string | null,
  isAdmin: boolean = false,
): Profile {
  return {
    id: row.id,
    email: extractUserContactEmail(user, row.email),
    displayName: row.display_name ?? "",
    avatarUrl: avatarUrl || null,
    ...computeAvatarFlags(row.avatar_key, row.default_avatar_key),
    authProvider: extractUserAuthProvider(user, row.auth_provider),
    isAdmin: isAdmin || undefined,
    createdAt: row.created_at,
  };
}

export async function registerWithPassword(
  ctx: SupabaseRepoContext,
  input: RegisterInput,
): Promise<RegisterResult> {
  ctx.ensureConfigured();
  const supabase = await createSupabaseServerClient();
  const normalizedEmail = input.email.trim().toLowerCase();
  const trimmedName = input.displayName.trim();

  if (trimmedName.length < 1 || trimmedName.length > 50) {
    throw new AppError("INVALID_NAME", "Tên hiển thị cần từ 1 đến 50 ký tự.", 400);
  }

  const { data, error } = await supabase.auth.signUp({
    email: normalizedEmail,
    password: input.password,
    options: {
      emailRedirectTo: ctx.buildAuthCallbackUrl(input.nextPath),
      data: {
        display_name: trimmedName,
      },
    },
  });

  if (error) {
    const msg = error.message.toLowerCase();
    if (error.status === 429 || msg.includes("rate limit")) {
      throw new AppError(
        "RATE_LIMITED",
        "Bạn yêu cầu gửi email hơi nhanh. Vui lòng đợi ít phút rồi thử lại.",
        429,
      );
    }
    if (msg.includes("already registered") || msg.includes("user already")) {
      // Tránh lộ email đã tồn tại trong hệ thống (anti-enumeration)
      return { ok: true, requiresEmailConfirmation: true };
    }
    if (msg.includes("password")) {
      throw new AppError("WEAK_PASSWORD", "Mật khẩu chưa đạt yêu cầu tối thiểu.", 400);
    }
    throw new AppError("REGISTER_FAILED", "Không thể đăng ký lúc này. Vui lòng thử lại.", 400);
  }

  // Chặn tuyệt đối trường hợp server cấp session trước khi bấm link xác nhận email
  if (data.session && !data.user?.email_confirmed_at) {
    await supabase.auth.signOut();
  }

  return { ok: true, requiresEmailConfirmation: true };
}

export async function loginWithPassword(
  ctx: SupabaseRepoContext,
  email: string,
  password: string,
): Promise<LoginResult> {
  ctx.ensureConfigured();
  const supabase = await createSupabaseServerClient();
  const normalizedEmail = email.trim().toLowerCase();

  const { data, error } = await supabase.auth.signInWithPassword({
    email: normalizedEmail,
    password,
  });

  if (error) {
    const msg = error.message.toLowerCase();
    if (msg.includes("email not confirmed")) {
      throw new AppError(
        "EMAIL_NOT_VERIFIED",
        "Tài khoản chưa xác nhận email kích hoạt. Vui lòng mở hộp thư để bấm link kích hoạt hoặc gửi lại email.",
        403,
      );
    }
    if (error.status === 429 || msg.includes("rate limit")) {
      throw new AppError(
        "RATE_LIMITED",
        "Đăng nhập quá nhiều lần. Vui lòng đợi ít phút rồi thử lại.",
        429,
      );
    }
    throw new AppError("INVALID_CREDENTIALS", "Email hoặc mật khẩu chưa đúng.", 401);
  }

  if (!data.user || !data.user.email_confirmed_at) {
    await supabase.auth.signOut();
    throw new AppError(
      "EMAIL_NOT_VERIFIED",
      "Tài khoản chưa xác nhận email kích hoạt. Vui lòng kiểm tra hộp thư.",
      403,
    );
  }

  const banStatus = await getUserBanState(data.user.id);
  if (banStatus.isBanned) {
    await supabase.auth.signOut();
    throw new AppError("ACCOUNT_BANNED", formatBanMessage(banStatus), 403);
  }

  const profile = await ctx.loadAndSyncProfileForUser(supabase, data.user, normalizedEmail);
  return {
    profile,
    needsDisplayName: profile.displayName.trim().length === 0,
    expiresAt: data.session?.expires_at ?? null,
  };
}

export async function resendVerificationEmail(
  ctx: SupabaseRepoContext,
  email: string,
  nextPath?: string,
): Promise<{ ok: true }> {
  ctx.ensureConfigured();
  const supabase = await createSupabaseServerClient();
  const normalizedEmail = email.trim().toLowerCase();

  const { error } = await supabase.auth.resend({
    type: "signup",
    email: normalizedEmail,
    options: {
      emailRedirectTo: ctx.buildAuthCallbackUrl(nextPath),
    },
  });

  if (error) {
    const msg = error.message.toLowerCase();
    if (error.status === 429 || msg.includes("rate limit") || msg.includes("security purposes")) {
      throw new AppError(
        "RATE_LIMITED",
        "Bạn yêu cầu gửi lại hơi nhanh. Vui lòng đợi khoảng 1 phút rồi thử lại.",
        429,
      );
    }
    return { ok: true };
  }

  return { ok: true };
}

export async function requestPasswordReset(
  ctx: SupabaseRepoContext,
  email: string,
): Promise<{ ok: true }> {
  ctx.ensureConfigured();
  const supabase = await createSupabaseServerClient();
  const normalizedEmail = email.trim().toLowerCase();

  const { error } = await supabase.auth.resetPasswordForEmail(normalizedEmail, {
    redirectTo: ctx.buildAuthCallbackUrl("/login?mode=reset"),
  });

  if (error) {
    const msg = error.message.toLowerCase();
    if (error.status === 429 || msg.includes("rate limit") || msg.includes("security purposes")) {
      throw new AppError(
        "RATE_LIMITED",
        "Bạn yêu cầu đặt lại mật khẩu hơi nhanh. Vui lòng đợi ít phút.",
        429,
      );
    }
    return { ok: true };
  }
  return { ok: true };
}

export async function updatePassword(
  ctx: SupabaseRepoContext,
  newPassword: string,
): Promise<{ ok: true }> {
  const { supabase, user } = await ctx.requireUser();
  if (extractUserAuthProvider(user) === "google") {
    throw new AppError(
      "OAUTH_ACCOUNT_NO_PASSWORD",
      "Tài khoản Google không sử dụng mật khẩu riêng. Vui lòng tiếp tục đăng nhập bằng Google.",
      400,
    );
  }
  const { error } = await supabase.auth.updateUser({
    password: newPassword,
  });
  if (error) {
    throw new AppError("PASSWORD_UPDATE_FAILED", "Không thể cập nhật mật khẩu lúc này.", 400);
  }
  return { ok: true };
}

export async function getRealtimeAccessToken(
  ctx: SupabaseRepoContext,
): Promise<RealtimeTokenResult> {
  if (!isSupabaseConfigured()) {
    return { accessToken: null, expiresAt: null };
  }
  const { supabase, user, banStatus } = await ctx.readAuthContext();
  if (!user || !user.email_confirmed_at || banStatus?.isBanned) {
    return { accessToken: null, expiresAt: null };
  }
  const {
    data: { session },
  } = await supabase.auth.getSession();
  return {
    accessToken: session?.access_token ?? null,
    expiresAt: session?.expires_at ?? null,
  };
}

export async function getCurrentProfile(ctx: SupabaseRepoContext): Promise<Profile | null> {
  if (!isSupabaseConfigured()) return null;
  const { supabase, user, banStatus } = await ctx.readAuthContext();
  if (!user || !user.email_confirmed_at || banStatus?.isBanned) return null;

  return ctx.loadAndSyncProfileForUser(supabase, user);
}

export async function updateDisplayName(
  ctx: SupabaseRepoContext,
  displayName: string,
): Promise<Profile> {
  const { supabase, user } = await ctx.requireUser();
  const trimmed = displayName.trim();
  if (trimmed.length < 1 || trimmed.length > 50) {
    throw new AppError("INVALID_NAME", "Tên hiển thị cần từ 1 đến 50 ký tự.", 400);
  }
  const { data: existing } = await supabase
    .from("profiles")
    .select("id")
    .eq("id", user.id)
    .maybeSingle();

  const { data, error } = existing
    ? await supabase
        .from("profiles")
        .update({
          display_name: trimmed,
          updated_at: new Date().toISOString(),
        })
        .eq("id", user.id)
        .select("*")
        .single()
    : await supabase
        .from("profiles")
        .insert({
          id: user.id,
          email: extractUserContactEmail(user),
          display_name: trimmed,
          updated_at: new Date().toISOString(),
        })
        .select("*")
        .single();
  if (error) throw mapRpcError(error);

  const avatarKey = (data.avatar_key as string | null) ?? null;
  const [avatarUrl, adminCheck] = await Promise.all([
    avatarKey ? createPresignedR2Url(avatarKey, AVATAR_URL_TTL) : Promise.resolve(null),
    verifyAdminDualKey(user.id),
    invalidateUserProfileCache(user.id),
    invalidatePublicCaches({ lobby: true, feed: true }),
  ]);

  return mapProfileRow(user, data, avatarUrl || null, Boolean(adminCheck));
}

export async function uploadAvatar(
  ctx: SupabaseRepoContext,
  fileBuffer: Buffer,
): Promise<Profile> {
  const { supabase, user } = await ctx.requireUser();
  const sanitized = await sanitizeAndCompressAvatar(fileBuffer);

  const { data: existing } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();

  const oldAvatarKey = (existing?.avatar_key as string | null) ?? null;
  const defaultAvatarKey = (existing?.default_avatar_key as string | null) ?? null;
  const newAvatarKey = buildAvatarObjectKey(user.id);

  await uploadBufferToR2(newAvatarKey, sanitized.buffer, sanitized.mimeType);

  const { data: updated, error } = existing
    ? await supabase
        .from("profiles")
        .update({
          avatar_key: newAvatarKey,
          updated_at: new Date().toISOString(),
        })
        .eq("id", user.id)
        .select("*")
        .single()
    : await supabase
        .from("profiles")
        .insert({
          id: user.id,
          email: extractUserContactEmail(user),
          display_name: "",
          avatar_key: newAvatarKey,
          updated_at: new Date().toISOString(),
        })
        .select("*")
        .single();

  if (error) {
    await deleteObjectFromR2(newAvatarKey).catch(() => {});
    throw mapRpcError(error);
  }

  if (oldAvatarKey && oldAvatarKey !== newAvatarKey && oldAvatarKey !== defaultAvatarKey) {
    await deleteObjectFromR2(oldAvatarKey).catch(() => {});
  }

  const [avatarUrl, adminCheck] = await Promise.all([
    createPresignedR2Url(newAvatarKey, AVATAR_URL_TTL),
    verifyAdminDualKey(user.id),
    invalidateUserProfileCache(user.id),
    invalidatePublicCaches({ lobby: true, feed: true }),
  ]);
  return mapProfileRow(user, updated, avatarUrl || null, Boolean(adminCheck));
}

export async function deleteAvatar(ctx: SupabaseRepoContext): Promise<Profile> {
  const { supabase, user } = await ctx.requireUser();
  const { data: existing, error: fetchErr } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();

  if (fetchErr) throw mapRpcError(fetchErr);
  if (!existing) {
    throw new AppError("PROFILE_NOT_FOUND", "Không tìm thấy hồ sơ người dùng.", 404);
  }

  const oldKey = (existing.avatar_key as string | null) ?? null;
  const defaultKey = (existing.default_avatar_key as string | null) ?? null;
  const hasCustom = Boolean(oldKey && oldKey !== defaultKey);

  if (!hasCustom) {
    const [currentUrl, adminCheck] = await Promise.all([
      oldKey ? createPresignedR2Url(oldKey, AVATAR_URL_TTL) : Promise.resolve(null),
      verifyAdminDualKey(user.id),
    ]);
    return mapProfileRow(user, existing, currentUrl || null, Boolean(adminCheck));
  }

  const { data: updated, error } = await supabase
    .from("profiles")
    .update({
      avatar_key: defaultKey,
      updated_at: new Date().toISOString(),
    })
    .eq("id", user.id)
    .select("*")
    .single();

  if (error) throw mapRpcError(error);

  const [restoredUrl, adminCheck] = await Promise.all([
    defaultKey ? createPresignedR2Url(defaultKey, AVATAR_URL_TTL) : Promise.resolve(null),
    verifyAdminDualKey(user.id),
    deleteObjectFromR2(oldKey!).catch(() => {}),
    invalidateUserProfileCache(user.id),
    invalidatePublicCaches({ lobby: true, feed: true }),
  ]);

  return mapProfileRow(user, updated, restoredUrl || null, Boolean(adminCheck));
}

export async function logout(): Promise<void> {
  if (!isSupabaseConfigured()) return;
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
}


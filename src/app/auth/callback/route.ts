import { createServerClient, type CookieOptions } from "@supabase/ssr";
import type { EmailOtpType, User } from "@supabase/supabase-js";
import type { NextRequest } from "next/server";
import { getSiteUrl, isSupabaseConfigured } from "@/lib/env";
import { verifyAdminDualKey } from "@/lib/security/admin-auth";
import { sanitizeInternalNextPath } from "@/lib/security/http";
import { getUserBanState } from "@/lib/security/user-ban";
import { redirectWithAuthCookies } from "@/lib/supabase/cookies";
import {
  extractUserContactEmail,
  extractUserDisplayName,
  resolveRequestOrigin,
} from "@/lib/supabase/user-identity";

const VALID_OTP_TYPES = new Set<EmailOtpType>([
  "magiclink",
  "email",
  "signup",
  "invite",
  "recovery",
  "email_change",
]);

function redirectWithCookies(
  url: string | URL,
  pendingCookies: Array<{ name: string; value: string; options: CookieOptions }>,
  request: NextRequest,
) {
  return redirectWithAuthCookies(url, pendingCookies, request);
}

function unwrapCallbackNextPath(candidatePath: string, origin: string): string {
  const sanitized = sanitizeInternalNextPath(candidatePath);
  try {
    const parsed = new URL(sanitized, origin);
    if (parsed.pathname !== "/auth/callback") {
      return sanitized;
    }
    const nested = sanitizeInternalNextPath(parsed.searchParams.get("next"));
    const nestedPath = new URL(nested, origin).pathname;
    return nestedPath === "/auth/callback" ? "/" : nested;
  } catch {
    return "/";
  }
}

function resolveSafeNextPath(requestUrl: URL, origin: string): string {
  const raw = requestUrl.searchParams.get("next")?.trim();
  if (!raw) return "/";

  if (raw.startsWith("http://") || raw.startsWith("https://")) {
    try {
      const parsed = new URL(raw);
      const allowedOrigins = new Set<string>([origin]);
      try {
        allowedOrigins.add(new URL(getSiteUrl()).origin);
      } catch {
        // Bỏ qua nếu NEXT_PUBLIC_SITE_URL không hợp lệ
      }
      if (!allowedOrigins.has(parsed.origin)) {
        return "/";
      }
      return unwrapCallbackNextPath(`${parsed.pathname}${parsed.search}${parsed.hash}`, origin);
    } catch {
      return "/";
    }
  }

  return unwrapCallbackNextPath(raw, origin);
}

export async function GET(request: NextRequest) {
  const requestUrl = new URL(request.url);
  const origin = resolveRequestOrigin(request, requestUrl);
  const code = requestUrl.searchParams.get("code");
  const tokenHash = requestUrl.searchParams.get("token_hash");
  const otpType = requestUrl.searchParams.get("type");
  const errorParam = requestUrl.searchParams.get("error");
  const safeNext = resolveSafeNextPath(requestUrl, origin);

  if (errorParam) {
    const errCode = errorParam === "access_denied" ? "oauth_cancelled" : "link_expired";
    return redirectWithCookies(
      `${origin}/login?next=${encodeURIComponent(safeNext)}&auth_error=${errCode}`,
      [],
      request,
    );
  }

  if (!isSupabaseConfigured()) {
    return redirectWithCookies(`${origin}/login?auth_error=not_configured`, [], request);
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  const pendingCookies: Array<{ name: string; value: string; options: CookieOptions }> = [];

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(
        cookiesToSet: Array<{ name: string; value: string; options: CookieOptions }>,
      ) {
        cookiesToSet.forEach(({ name, value, options }) => {
          request.cookies.set(name, value);
          pendingCookies.push({ name, value, options });
        });
      },
    },
  });

  let authError: { message?: string } | null = null;
  let authedUser: User | null = null;

  if (code) {
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    authError = error;
    authedUser = data.user ?? null;
  } else if (tokenHash && otpType && VALID_OTP_TYPES.has(otpType as EmailOtpType)) {
    const { data, error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: otpType as EmailOtpType,
    });
    authError = error;
    authedUser = data.user ?? null;
  } else {
    return redirectWithCookies(
      `${origin}/login?next=${encodeURIComponent(safeNext)}&auth_error=missing_code`,
      pendingCookies,
      request,
    );
  }

  if (authError || !authedUser) {
    const errCode = authError?.message?.toLowerCase().includes("code verifier")
      ? "pkce_mismatch"
      : "link_expired";
    return redirectWithCookies(
      `${origin}/login?next=${encodeURIComponent(safeNext)}&auth_error=${errCode}`,
      pendingCookies,
      request,
    );
  }

  if (!authedUser.email_confirmed_at) {
    await supabase.auth.signOut();
    return redirectWithCookies(
      `${origin}/login?next=${encodeURIComponent(safeNext)}&auth_error=email_not_verified`,
      pendingCookies,
      request,
    );
  }

  const banState = await getUserBanState(authedUser.id);
  if (banState.isBanned) {
    await supabase.auth.signOut();
    return redirectWithCookies(
      `${origin}/login?next=${encodeURIComponent(safeNext)}&auth_error=account_banned`,
      pendingCookies,
      request,
    );
  }

  if (otpType === "recovery" || safeNext.startsWith("/login?mode=reset")) {
    const resetDestination = safeNext.startsWith("/login?mode=reset")
      ? safeNext
      : "/login?mode=reset";
    return redirectWithCookies(new URL(resetDestination, origin), pendingCookies, request);
  }

  const { data: profileRow } = await supabase
    .from("profiles")
    .select("display_name")
    .eq("id", authedUser.id)
    .maybeSingle();

  let hasDisplayName = Boolean((profileRow?.display_name ?? "").trim());
  const metadataName = extractUserDisplayName(authedUser);

  if (!hasDisplayName && metadataName) {
    const { error: syncErr } = profileRow
      ? await supabase
          .from("profiles")
          .update({
            display_name: metadataName,
            updated_at: new Date().toISOString(),
          })
          .eq("id", authedUser.id)
      : await supabase.from("profiles").insert({
          id: authedUser.id,
          email: extractUserContactEmail(authedUser),
          display_name: metadataName,
          updated_at: new Date().toISOString(),
        });
    if (!syncErr) {
      hasDisplayName = true;
    }
  }

  let destination = safeNext;
  if (!safeNext.startsWith("/invite/") && !hasDisplayName) {
    destination =
      safeNext !== "/"
        ? `/onboarding?next=${encodeURIComponent(safeNext)}`
        : "/onboarding";
  }

  const adminVerified = await verifyAdminDualKey(authedUser.id);
  if (adminVerified) {
    destination = "/admin";
  }

  return redirectWithCookies(new URL(destination, origin), pendingCookies, request);
}

import { createServerClient, type CookieOptions } from "@supabase/ssr";
import type { EmailOtpType, User } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { getSiteUrl, isSupabaseConfigured } from "@/lib/env";
import { sanitizeInternalNextPath } from "@/lib/security/http";
import { hardenAuthCookieOptions } from "@/lib/supabase/cookies";

const VALID_OTP_TYPES = new Set<EmailOtpType>([
  "magiclink",
  "email",
  "signup",
  "invite",
  "recovery",
  "email_change",
]);

function resolveOrigin(request: NextRequest, requestUrl: URL): string {
  if (process.env.NODE_ENV === "development") {
    return requestUrl.origin;
  }

  try {
    const siteUrl = new URL(getSiteUrl());
    const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
    if (forwardedHost && forwardedHost === siteUrl.host) {
      return siteUrl.origin;
    }
    return siteUrl.origin;
  } catch {
    return requestUrl.origin;
  }
}

function redirectWithCookies(
  url: string | URL,
  pendingCookies: Array<{ name: string; value: string; options: CookieOptions }>,
  request: NextRequest,
) {
  const response = NextResponse.redirect(url);
  for (const { name, value, options } of pendingCookies) {
    response.cookies.set(name, value, hardenAuthCookieOptions(options, request));
  }
  response.headers.set("Cache-Control", "no-store, max-age=0");
  response.headers.set("Pragma", "no-cache");
  return response;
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
  const origin = resolveOrigin(request, requestUrl);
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
  const rawMeta = (authedUser.user_metadata ?? {}) as Record<string, unknown>;
  const metadataName =
    (typeof rawMeta.display_name === "string" && rawMeta.display_name.trim()) ||
    (typeof rawMeta.full_name === "string" && rawMeta.full_name.trim()) ||
    (typeof rawMeta.name === "string" && rawMeta.name.trim()) ||
    "";

  if (!hasDisplayName && metadataName) {
    const { error: syncErr } = await supabase.from("profiles").upsert({
      id: authedUser.id,
      email: authedUser.email ?? "",
      display_name: metadataName.slice(0, 50),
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

  return redirectWithCookies(new URL(destination, origin), pendingCookies, request);
}

import type { CookieOptions } from "@supabase/ssr";
import { NextResponse } from "next/server";

export const SUPABASE_AUTH_COOKIE_RE = /^(sb-.+-auth-token)(?:\.(\d+))?$/;

export interface CookieRequestContext {
  url?: string;
  headers: Headers;
}

export function isHttpsRequest(context?: CookieRequestContext): boolean {
  if (!context) {
    return process.env.NODE_ENV === "production";
  }

  const forwardedProto = context.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  if (forwardedProto === "https") return true;
  if (forwardedProto === "http") return false;

  if (context.url) {
    try {
      const parsed = new URL(context.url);
      if (parsed.protocol === "https:") return true;
      if (parsed.protocol === "http:") return false;
    } catch {
      // Ignore malformed URL and fall back to Host check
    }
  }

  const host = context.headers.get("host")?.toLowerCase() ?? "";
  if (
    host.startsWith("localhost") ||
    host.startsWith("127.0.0.1") ||
    host.startsWith("[::1]")
  ) {
    return false;
  }

  return process.env.NODE_ENV === "production";
}

function resolveSecureFlag(context?: CookieRequestContext): boolean {
  const override = process.env.SESSION_COOKIE_SECURE?.trim().toLowerCase();
  if (override === "true") return true;
  if (override === "false") return false;
  return isHttpsRequest(context);
}

/**
 * Ép toàn bộ cookie phiên đăng nhập (access_token / refresh_token của Supabase)
 * sang HttpOnly + SameSite=Lax (và Secure trên HTTPS production) để ngăn XSS đọc token.
 */
export function hardenAuthCookieOptions(
  options?: CookieOptions,
  context?: CookieRequestContext,
): CookieOptions {
  return {
    ...options,
    httpOnly: true,
    sameSite: options?.sameSite ?? "lax",
    path: options?.path ?? "/",
    secure: resolveSecureFlag(context),
  };
}

export function redirectWithAuthCookies(
  url: string | URL,
  pendingCookies: Array<{ name: string; value: string; options: CookieOptions }>,
  requestContext: CookieRequestContext,
  extraTransform?: (response: NextResponse) => void,
): NextResponse {
  const response = NextResponse.redirect(url);
  extraTransform?.(response);
  for (const { name, value, options } of pendingCookies) {
    response.cookies.set(name, value, hardenAuthCookieOptions(options, requestContext));
  }
  response.headers.set("Cache-Control", "no-store, max-age=0");
  response.headers.set("Pragma", "no-cache");
  return response;
}

export function isMissingSchemaColumnError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  if (error.code === "42703" || error.code === "PGRST204") return true;
  const msg = (error.message || "").toLowerCase();
  return msg.includes("google_sub") || msg.includes("auth_provider");
}


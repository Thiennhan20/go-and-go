import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getAdminUserIds, getSiteUrl } from "@/lib/env";
import { hardenAuthCookieOptions, SUPABASE_AUTH_COOKIE_RE } from "@/lib/supabase/cookies";

const STATE_CHANGING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function buildContentSecurityPolicy(): string {
  const scriptSrc =
    process.env.NODE_ENV !== "production"
      ? "'self' 'unsafe-inline' 'unsafe-eval' https://challenges.cloudflare.com"
      : "'self' 'unsafe-inline' https://challenges.cloudflare.com";

  return [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://*.r2.cloudflarestorage.com https://tile.openstreetmap.org https://*.tile.openstreetmap.org https://lh3.googleusercontent.com",
    "media-src 'self' blob: https://*.r2.cloudflarestorage.com",
    "font-src 'self' data:",
    "connect-src 'self' blob: https://*.supabase.co wss://*.supabase.co https://*.r2.cloudflarestorage.com https://us.i.posthog.com https://us-assets.i.posthog.com https://eu.i.posthog.com https://eu-assets.i.posthog.com https://challenges.cloudflare.com",
    "frame-src 'self' https://challenges.cloudflare.com",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

function applySecurityHeaders(
  response: NextResponse,
  pathname: string,
  request: NextRequest,
): NextResponse {
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set("Permissions-Policy", "camera=(self), geolocation=(self), microphone=()");
  response.headers.set("Content-Security-Policy", buildContentSecurityPolicy());

  const forwardedProto = request.headers.get("x-forwarded-proto");
  if (request.nextUrl.protocol === "https:" || forwardedProto === "https") {
    response.headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }

  if (pathname.startsWith("/api/auth/") || pathname.startsWith("/api/cron/")) {
    response.headers.set("Cache-Control", "no-store, max-age=0");
    response.headers.set("Pragma", "no-cache");
  } else if (
    pathname === "/admin" ||
    pathname.startsWith("/admin/") ||
    pathname.startsWith("/api/admin/")
  ) {
    response.headers.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
    response.headers.set("Pragma", "no-cache");
    response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
    response.headers.set("Referrer-Policy", "no-referrer");
  }
  return response;
}

function isValidSameOriginRequest(request: NextRequest): boolean {
  const allowedOrigins = new Set<string>([request.nextUrl.origin]);
  try {
    allowedOrigins.add(new URL(getSiteUrl()).origin);
  } catch {
    // Ignore invalid NEXT_PUBLIC_SITE_URL
  }

  const origin = request.headers.get("origin");
  if (origin) {
    return allowedOrigins.has(origin);
  }

  const secFetchSite = request.headers.get("sec-fetch-site");
  if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
    return false;
  }

  return true;
}

const TOKEN_REFRESH_LEEWAY_MS = 90_000;

function decodeBase64UrlToUtf8(input: string): string {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (input.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function readSupabaseCookieValue(request: NextRequest): string | null {
  const all = request.cookies.getAll();
  const baseValues = new Map<string, string>();
  const chunkMap = new Map<string, Map<number, string>>();

  for (const cookie of all) {
    const match = cookie.name.match(SUPABASE_AUTH_COOKIE_RE);
    if (!match) continue;
    const baseName = match[1];
    const chunkIndex = match[2];
    if (chunkIndex === undefined) {
      baseValues.set(baseName, cookie.value);
    } else {
      const idx = Number(chunkIndex);
      let chunks = chunkMap.get(baseName);
      if (!chunks) {
        chunks = new Map<number, string>();
        chunkMap.set(baseName, chunks);
      }
      chunks.set(idx, cookie.value);
    }
  }

  for (const [, value] of baseValues) {
    if (value) return value;
  }

  for (const [, chunks] of chunkMap) {
    const combined: string[] = [];
    for (let i = 0; ; i += 1) {
      const part = chunks.get(i);
      if (part === undefined) break;
      combined.push(part);
    }
    if (combined.length > 0) {
      return combined.join("");
    }
  }

  return null;
}

function extractJwtSubFromCookie(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const decoded = raw.startsWith("base64-")
      ? decodeBase64UrlToUtf8(raw.slice("base64-".length))
      : raw;
    const session = JSON.parse(decoded) as { access_token?: string };
    if (!session.access_token) return null;
    const parts = session.access_token.split(".");
    if (parts.length !== 3 || !parts[1]) return null;
    const payload = JSON.parse(decodeBase64UrlToUtf8(parts[1])) as { sub?: unknown };
    return typeof payload.sub === "string" && payload.sub.trim() ? payload.sub.trim() : null;
  } catch {
    return null;
  }
}

/**
 * Chỉ cần chạy supabase.auth.getUser() ở middleware cho page request khi có cookie phiên
 * và access_token sắp hết hạn/không đọc được exp (cần làm mới cookie trước khi RSC chạy).
 */
function needsMiddlewareTokenRefresh(request: NextRequest): boolean {
  const raw = readSupabaseCookieValue(request);
  if (!raw) return false;

  try {
    const decoded = raw.startsWith("base64-")
      ? decodeBase64UrlToUtf8(raw.slice("base64-".length))
      : raw;
    const session = JSON.parse(decoded) as {
      access_token?: string;
      expires_at?: number;
    };

    if (!session.access_token) return true;
    const parts = session.access_token.split(".");
    let expSeconds: number | null = null;
    if (parts.length === 3 && parts[1]) {
      const payload = JSON.parse(decodeBase64UrlToUtf8(parts[1])) as { exp?: number };
      if (typeof payload.exp === "number") {
        expSeconds = payload.exp;
      }
    }
    if (expSeconds === null && typeof session.expires_at === "number") {
      expSeconds = session.expires_at;
    }
    if (expSeconds === null) return true;

    return expSeconds * 1000 - Date.now() <= TOKEN_REFRESH_LEEWAY_MS;
  } catch {
    return true;
  }
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname.startsWith("/api/") && STATE_CHANGING_METHODS.has(request.method)) {
    if (!isValidSameOriginRequest(request)) {
      const forbidden = NextResponse.json(
        {
          error: {
            code: "CSRF_FORBIDDEN",
            message: "Yêu cầu không hợp lệ do sai nguồn truy cập (Origin).",
          },
        },
        { status: 403 },
      );
      return applySecurityHeaders(forbidden, pathname, request);
    }
  }

  // Fast-path stealth 404 trước khi Next.js streaming SSR flush HTTP 200.
  // Không bao giờ cấp quyền admin ở middleware; AdminLayout vẫn xác minh Dual-Key đầy đủ.
  if (pathname === "/admin" || pathname.startsWith("/admin/")) {
    const rawCookie = readSupabaseCookieValue(request);
    const allowlist = getAdminUserIds();
    const sub = extractJwtSubFromCookie(rawCookie);
    if (!rawCookie || allowlist.size === 0 || (sub !== null && !allowlist.has(sub.toLowerCase()))) {
      const stealthNotFound = NextResponse.rewrite(
        new URL("/__admin_stealth_404__", request.url),
        { status: 404 },
      );
      return applySecurityHeaders(stealthNotFound, pathname, request);
    }
  }

  // Các /api/* tự xác thực qua getUser() và có quyền ghi cookie trực tiếp -> bỏ qua lần gọi trùng ở middleware
  if (pathname.startsWith("/api/") || !needsMiddlewareTokenRefresh(request)) {
    return applySecurityHeaders(NextResponse.next(), pathname, request);
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    return applySecurityHeaders(NextResponse.next(), pathname, request);
  }

  let response = NextResponse.next({
    request,
  });

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(
        cookiesToSet: Array<{ name: string; value: string; options: CookieOptions }>,
      ) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, hardenAuthCookieOptions(options, request)),
        );
      },
    },
  });

  await supabase.auth.getUser();
  return applySecurityHeaders(response, pathname, request);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|robots.txt|sitemap.xml|auth/callback|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};

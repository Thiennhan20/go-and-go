import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { checkSlidingRateLimit } from "@/lib/domain/rate-limit";
import { getSiteUrl, isSupabaseConfigured } from "@/lib/env";
import { getClientIp, sanitizeInternalNextPath } from "@/lib/security/http";
import { hardenAuthCookieOptions } from "@/lib/supabase/cookies";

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

export async function GET(request: NextRequest) {
  const requestUrl = new URL(request.url);
  const origin = resolveOrigin(request, requestUrl);
  const safeNext = sanitizeInternalNextPath(requestUrl.searchParams.get("next"));

  const ip = getClientIp(request);
  const limit = checkSlidingRateLimit(`auth:oauth:ip:${ip}`, 20, 15 * 60_000);
  if (!limit.allowed) {
    const res = NextResponse.redirect(
      `${origin}/login?next=${encodeURIComponent(safeNext)}&auth_error=oauth_failed`,
    );
    res.headers.set("Cache-Control", "no-store, max-age=0");
    res.headers.set("Pragma", "no-cache");
    return res;
  }

  if (!isSupabaseConfigured()) {
    const res = NextResponse.redirect(`${origin}/login?auth_error=not_configured`);
    res.headers.set("Cache-Control", "no-store, max-age=0");
    return res;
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

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: `${origin}/auth/callback?next=${encodeURIComponent(safeNext)}`,
      skipBrowserRedirect: true,
      queryParams: {
        prompt: "select_account",
      },
    },
  });

  if (error || !data.url) {
    const failed = NextResponse.redirect(
      `${origin}/login?next=${encodeURIComponent(safeNext)}&auth_error=oauth_failed`,
    );
    failed.headers.set("Cache-Control", "no-store, max-age=0");
    failed.headers.set("Pragma", "no-cache");
    return failed;
  }

  const response = NextResponse.redirect(data.url);
  for (const { name, value, options } of pendingCookies) {
    response.cookies.set(name, value, hardenAuthCookieOptions(options, request));
  }
  response.headers.set("Cache-Control", "no-store, max-age=0");
  response.headers.set("Pragma", "no-cache");
  return response;
}


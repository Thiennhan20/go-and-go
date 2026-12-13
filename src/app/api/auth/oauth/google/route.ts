import { NextResponse, type NextRequest } from "next/server";
import { checkSlidingRateLimit } from "@/lib/domain/rate-limit";
import { isSeparateGoogleOAuthConfigured, isSupabaseConfigured } from "@/lib/env";
import { createGoogleAuthorizationRedirect, setGoogleOAuthCookie } from "@/lib/google/oauth";
import { getClientIp, sanitizeInternalNextPath } from "@/lib/security/http";
import { resolveRequestOrigin } from "@/lib/supabase/user-identity";

function redirectNoStore(targetUrl: string): NextResponse {
  const response = NextResponse.redirect(targetUrl);
  response.headers.set("Cache-Control", "no-store, max-age=0");
  response.headers.set("Pragma", "no-cache");
  return response;
}

export async function GET(request: NextRequest) {
  const requestUrl = new URL(request.url);
  const origin = resolveRequestOrigin(request, requestUrl);
  const safeNext = sanitizeInternalNextPath(requestUrl.searchParams.get("next"));

  const ip = getClientIp(request);
  const limit = await checkSlidingRateLimit(`auth:oauth:ip:${ip}`, 20, 15 * 60_000);
  if (!limit.allowed) {
    return redirectNoStore(
      `${origin}/login?next=${encodeURIComponent(safeNext)}&auth_error=oauth_failed`,
    );
  }

  if (!isSupabaseConfigured()) {
    return redirectNoStore(`${origin}/login?auth_error=not_configured`);
  }

  if (!isSeparateGoogleOAuthConfigured()) {
    return redirectNoStore(
      `${origin}/login?next=${encodeURIComponent(safeNext)}&auth_error=oauth_not_configured`,
    );
  }

  try {
    const { authorizeUrl, cookieValue } = await createGoogleAuthorizationRedirect(origin, safeNext);
    const response = redirectNoStore(authorizeUrl);
    setGoogleOAuthCookie(response, cookieValue, request);
    return response;
  } catch {
    return redirectNoStore(
      `${origin}/login?next=${encodeURIComponent(safeNext)}&auth_error=oauth_failed`,
    );
  }
}

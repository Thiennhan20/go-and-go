import type { NextRequest, NextResponse } from "next/server";
import { MAX_PHOTO_BYTES, sanitizeAndCompressAvatar } from "../domain/image-sanitizer";
import { getGoogleOAuthConfig, isR2Configured } from "../env";
import { buildDefaultAvatarObjectKey, uploadBufferToR2 } from "../storage/r2";
import { isHttpsRequest } from "../supabase/cookies";

export const GOOGLE_OAUTH_COOKIE_NAME = "__tdd_google_oauth";
const GOOGLE_AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_ENDPOINT = "https://openidconnect.googleapis.com/v1/userinfo";
const OAUTH_COOKIE_MAX_AGE_SECONDS = 600;
const GOOGLE_AVATAR_TIMEOUT_MS = 2500;

export interface GoogleOAuthStatePayload {
  state: string;
  codeVerifier: string;
  next: string;
}

export interface GoogleVerifiedUser {
  sub: string;
  email: string;
  name: string;
  picture: string | null;
}

export function normalizeGoogleAvatarUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "https:") return null;
    const host = parsed.hostname.toLowerCase();
    const isGoogleHost =
      host === "lh3.googleusercontent.com" ||
      /^lh\d+\.googleusercontent\.com$/.test(host) ||
      host.endsWith(".googleusercontent.com") ||
      host.endsWith(".ggpht.com");
    if (!isGoogleHost) return null;

    parsed.pathname = parsed.pathname.replace(/=s\d+(-c)?$/, "=s256$1");
    return parsed.toString();
  } catch {
    return null;
  }
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function randomToken(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  globalThis.crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

async function computePkceChallenge(codeVerifier: string): Promise<string> {
  const encoded = new TextEncoder().encode(codeVerifier);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", encoded);
  return toBase64Url(new Uint8Array(digest));
}

export function safeEqualText(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function buildGoogleCallbackUri(origin: string): string {
  return `${origin.replace(/\/+$/, "")}/api/auth/oauth/google/callback`;
}

export async function createGoogleAuthorizationRedirect(
  origin: string,
  safeNext: string,
): Promise<{ authorizeUrl: string; cookieValue: string }> {
  const config = getGoogleOAuthConfig();
  if (!config) {
    throw new Error("Thiếu GOOGLE_OAUTH_CLIENT_ID hoặc GOOGLE_OAUTH_CLIENT_SECRET.");
  }

  const state = randomToken(32);
  const codeVerifier = randomToken(48);
  const codeChallenge = await computePkceChallenge(codeVerifier);

  const authUrl = new URL(GOOGLE_AUTH_ENDPOINT);
  authUrl.searchParams.set("client_id", config.clientId);
  authUrl.searchParams.set("redirect_uri", buildGoogleCallbackUri(origin));
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("scope", "openid email profile");
  authUrl.searchParams.set("state", state);
  authUrl.searchParams.set("code_challenge", codeChallenge);
  authUrl.searchParams.set("code_challenge_method", "S256");
  authUrl.searchParams.set("prompt", "select_account");

  const payload: GoogleOAuthStatePayload = {
    state,
    codeVerifier,
    next: safeNext,
  };

  return {
    authorizeUrl: authUrl.toString(),
    cookieValue: JSON.stringify(payload),
  };
}

export function setGoogleOAuthCookie(
  response: NextResponse,
  cookieValue: string,
  request: NextRequest,
): void {
  response.cookies.set(GOOGLE_OAUTH_COOKIE_NAME, cookieValue, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: OAUTH_COOKIE_MAX_AGE_SECONDS,
    secure: isHttpsRequest(request),
  });
}

export function clearGoogleOAuthCookie(response: NextResponse, request: NextRequest): void {
  response.cookies.set(GOOGLE_OAUTH_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
    secure: isHttpsRequest(request),
  });
}

export function readGoogleOAuthCookie(request: NextRequest): GoogleOAuthStatePayload | null {
  const raw = request.cookies.get(GOOGLE_OAUTH_COOKIE_NAME)?.value;
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<GoogleOAuthStatePayload>;
    if (
      typeof parsed.state !== "string" ||
      !parsed.state ||
      typeof parsed.codeVerifier !== "string" ||
      !parsed.codeVerifier ||
      typeof parsed.next !== "string"
    ) {
      return null;
    }
    return {
      state: parsed.state,
      codeVerifier: parsed.codeVerifier,
      next: parsed.next,
    };
  } catch {
    return null;
  }
}

export async function exchangeGoogleCodeForUser(
  code: string,
  codeVerifier: string,
  origin: string,
): Promise<GoogleVerifiedUser> {
  const config = getGoogleOAuthConfig();
  if (!config) {
    throw new Error("Thiếu cấu hình Google OAuth.");
  }

  const body = new URLSearchParams({
    code,
    client_id: config.clientId,
    client_secret: config.clientSecret,
    redirect_uri: buildGoogleCallbackUri(origin),
    grant_type: "authorization_code",
    code_verifier: codeVerifier,
  });

  const tokenRes = await fetch(GOOGLE_TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
    cache: "no-store",
  });

  if (!tokenRes.ok) {
    throw new Error(`Google token exchange failed (${tokenRes.status}).`);
  }

  const tokenJson = (await tokenRes.json()) as { access_token?: string };
  const accessToken = tokenJson.access_token?.trim();
  if (!accessToken) {
    throw new Error("Google did not return an access_token.");
  }

  const userInfoRes = await fetch(GOOGLE_USERINFO_ENDPOINT, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });

  if (!userInfoRes.ok) {
    throw new Error(`Google userinfo fetch failed (${userInfoRes.status}).`);
  }

  const userInfo = (await userInfoRes.json()) as {
    sub?: string;
    email?: string;
    email_verified?: boolean;
    name?: string;
    picture?: string;
  };

  const sub = userInfo.sub?.trim();
  const email = userInfo.email?.trim().toLowerCase();
  if (!sub || !email || userInfo.email_verified !== true) {
    throw new Error("Google account email is missing or unverified.");
  }

  return {
    sub,
    email,
    name: (userInfo.name ?? "").trim().slice(0, 50),
    picture: normalizeGoogleAvatarUrl(userInfo.picture),
  };
}

export async function importGoogleAvatarToR2(
  userId: string,
  pictureUrl: string | null,
): Promise<string | null> {
  if (!pictureUrl || !isR2Configured()) {
    return null;
  }
  const safeUrl = normalizeGoogleAvatarUrl(pictureUrl);
  if (!safeUrl) {
    return null;
  }

  try {
    const response = await fetch(safeUrl, {
      redirect: "follow",
      signal: AbortSignal.timeout(GOOGLE_AVATAR_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!response.ok) return null;

    const declaredLength = Number(response.headers.get("content-length") ?? "0");
    if (declaredLength > MAX_PHOTO_BYTES) return null;

    const rawBuffer = Buffer.from(await response.arrayBuffer());
    if (rawBuffer.length === 0 || rawBuffer.length > MAX_PHOTO_BYTES) return null;

    const sanitized = await sanitizeAndCompressAvatar(rawBuffer);
    const objectKey = buildDefaultAvatarObjectKey(userId);
    await uploadBufferToR2(objectKey, sanitized.buffer, sanitized.mimeType);
    return objectKey;
  } catch {
    return null;
  }
}


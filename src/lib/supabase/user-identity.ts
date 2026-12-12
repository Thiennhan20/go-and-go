import type { User } from "@supabase/supabase-js";
import type { NextRequest } from "next/server";
import type { AuthProvider } from "../domain/types";
import { getSiteUrl } from "../env";

const SYNTHETIC_GOOGLE_DOMAIN = "@oauth.thiennhan.cv";

export function buildSyntheticGoogleAuthEmail(googleSub: string): string {
  const safeSub = googleSub.trim().replace(/[^a-zA-Z0-9._-]/g, "_");
  return `gg_${safeSub}${SYNTHETIC_GOOGLE_DOMAIN}`;
}

export function isSyntheticAuthEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return email.trim().toLowerCase().endsWith(SYNTHETIC_GOOGLE_DOMAIN);
}

export function extractUserAuthProvider(
  user: Pick<User, "app_metadata" | "user_metadata">,
  profileAuthProvider?: string | null,
): AuthProvider {
  if (profileAuthProvider === "google" || user.user_metadata?.auth_provider === "google") {
    return "google";
  }
  if (user.app_metadata?.provider === "google") {
    return "google";
  }
  return "email";
}

export function extractUserContactEmail(
  user: Pick<User, "email" | "user_metadata">,
  profileEmail?: string | null,
  fallbackEmail?: string,
): string {
  const candidates = [
    profileEmail,
    typeof user.user_metadata?.contact_email === "string" ? user.user_metadata.contact_email : null,
    user.email,
    fallbackEmail,
  ];
  for (const raw of candidates) {
    const trimmed = raw?.trim();
    if (trimmed && !isSyntheticAuthEmail(trimmed)) {
      return trimmed;
    }
  }
  return "";
}

export function extractUserDisplayName(
  user: Pick<User, "user_metadata">,
  profileDisplayName?: string | null,
): string {
  const fromProfile = profileDisplayName?.trim();
  if (fromProfile) return fromProfile.slice(0, 50);

  const rawMeta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const candidates = [rawMeta.display_name, rawMeta.full_name, rawMeta.name];
  for (const raw of candidates) {
    if (typeof raw === "string" && raw.trim()) {
      return raw.trim().slice(0, 50);
    }
  }
  return "";
}

export function resolveRequestOrigin(request: NextRequest, requestUrl: URL): string {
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


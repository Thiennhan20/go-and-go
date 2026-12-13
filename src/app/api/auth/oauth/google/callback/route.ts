import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isSeparateGoogleOAuthConfigured, isSupabaseConfigured } from "@/lib/env";
import { invalidateUserProfileCache } from "@/lib/redis/app-cache";
import {
  clearGoogleOAuthCookie,
  exchangeGoogleCodeForUser,
  importGoogleAvatarToR2,
  readGoogleOAuthCookie,
  safeEqualText,
} from "@/lib/google/oauth";
import { sanitizeInternalNextPath } from "@/lib/security/http";
import { deleteObjectFromR2 } from "@/lib/storage/r2";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { hardenAuthCookieOptions } from "@/lib/supabase/cookies";
import {
  buildSyntheticGoogleAuthEmail,
  resolveRequestOrigin,
} from "@/lib/supabase/user-identity";

function redirectWithSessionAndCleanup(
  url: string | URL,
  pendingCookies: Array<{ name: string; value: string; options: CookieOptions }>,
  request: NextRequest,
) {
  const response = NextResponse.redirect(url);
  clearGoogleOAuthCookie(response, request);
  for (const { name, value, options } of pendingCookies) {
    response.cookies.set(name, value, hardenAuthCookieOptions(options, request));
  }
  response.headers.set("Cache-Control", "no-store, max-age=0");
  response.headers.set("Pragma", "no-cache");
  return response;
}

function isMissingSchemaColumnError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === "42703" ||
    error.code === "PGRST204" ||
    Boolean(error.message?.toLowerCase().includes("column"))
  );
}

export async function GET(request: NextRequest) {
  const requestUrl = new URL(request.url);
  const origin = resolveRequestOrigin(request, requestUrl);
  const oauthStateCookie = readGoogleOAuthCookie(request);
  const safeNext = sanitizeInternalNextPath(oauthStateCookie?.next);

  const errorParam = requestUrl.searchParams.get("error");
  if (errorParam) {
    const errCode = errorParam === "access_denied" ? "oauth_cancelled" : "oauth_failed";
    return redirectWithSessionAndCleanup(
      `${origin}/login?next=${encodeURIComponent(safeNext)}&auth_error=${errCode}`,
      [],
      request,
    );
  }

  if (!isSupabaseConfigured()) {
    return redirectWithSessionAndCleanup(`${origin}/login?auth_error=not_configured`, [], request);
  }

  if (!isSeparateGoogleOAuthConfigured()) {
    return redirectWithSessionAndCleanup(
      `${origin}/login?next=${encodeURIComponent(safeNext)}&auth_error=oauth_not_configured`,
      [],
      request,
    );
  }

  const code = requestUrl.searchParams.get("code")?.trim();
  const state = requestUrl.searchParams.get("state")?.trim();
  if (
    !code ||
    !state ||
    !oauthStateCookie ||
    !safeEqualText(state, oauthStateCookie.state)
  ) {
    return redirectWithSessionAndCleanup(
      `${origin}/login?next=${encodeURIComponent(safeNext)}&auth_error=oauth_failed`,
      [],
      request,
    );
  }

  try {
    const googleUser = await exchangeGoogleCodeForUser(
      code,
      oauthStateCookie.codeVerifier,
      origin,
    );

    const admin = createSupabaseAdminClient();
    const syntheticEmail = buildSyntheticGoogleAuthEmail(googleUser.sub);

    const { data: existingProfile, error: lookupError } = await admin
      .from("profiles")
      .select("id, email, display_name, auth_provider, google_sub")
      .eq("google_sub", googleUser.sub)
      .maybeSingle();

    const migrationMissing = isMissingSchemaColumnError(lookupError);
    if (lookupError && !migrationMissing) {
      throw new Error(lookupError.message);
    }

    let targetAuthEmail = syntheticEmail;
    let existingProfileName = "";

    if (!migrationMissing && existingProfile) {
      existingProfileName = ((existingProfile.display_name as string | null) ?? "").trim();
      const { data: existingAuthUser } = await admin.auth.admin.getUserById(existingProfile.id);
      if (existingAuthUser.user?.email) {
        targetAuthEmail = existingAuthUser.user.email;
      }
      const prevMeta = (existingAuthUser.user?.user_metadata ?? {}) as Record<string, unknown>;
      if (
        prevMeta.auth_provider !== "google" ||
        prevMeta.google_sub !== googleUser.sub ||
        prevMeta.contact_email !== googleUser.email ||
        prevMeta.email_verified !== true
      ) {
        await admin.auth.admin.updateUserById(existingProfile.id, {
          user_metadata: {
            ...prevMeta,
            auth_provider: "google",
            google_sub: googleUser.sub,
            contact_email: googleUser.email,
            email_verified: true,
          },
        });
      }
    } else {
      const { error: createErr } = await admin.auth.admin.createUser({
        email: syntheticEmail,
        email_confirm: true,
        user_metadata: {
          auth_provider: "google",
          google_sub: googleUser.sub,
          contact_email: googleUser.email,
          display_name: googleUser.name,
          email_verified: true,
        },
      });
      if (createErr && !createErr.message.toLowerCase().includes("already")) {
        throw new Error(createErr.message);
      }
    }

    const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({
      type: "magiclink",
      email: targetAuthEmail,
    });
    const hashedToken = linkData.properties?.hashed_token;
    if (linkErr || !hashedToken) {
      throw new Error(linkErr?.message || "Failed to generate session token.");
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
    const pendingCookies: Array<{ name: string; value: string; options: CookieOptions }> = [];

    const supabase = createServerClient(supabaseUrl, anonKey, {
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

    const { data: otpData, error: otpErr } = await supabase.auth.verifyOtp({
      token_hash: hashedToken,
      type: "magiclink",
    });

    const authedUser = otpData.user;
    if (otpErr || !authedUser) {
      throw new Error(otpErr?.message || "Failed to establish OAuth session.");
    }

    const { data: currentProfileRow } = await admin
      .from("profiles")
      .select("display_name, avatar_key")
      .eq("id", authedUser.id)
      .maybeSingle();

    const currentName =
      existingProfileName ||
      ((currentProfileRow?.display_name as string | null) ?? "").trim();
    const resolvedDisplayName = currentName || googleUser.name;
    const existingAvatarKey = (currentProfileRow?.avatar_key as string | null) ?? null;
    const authedMeta = (authedUser.user_metadata ?? {}) as Record<string, unknown>;
    const alreadyImportedAvatar = authedMeta.google_avatar_imported === true;

    const importedAvatarKey =
      !existingAvatarKey && !alreadyImportedAvatar && googleUser.picture
        ? await importGoogleAvatarToR2(authedUser.id, googleUser.picture)
        : null;

    const nowIso = new Date().toISOString();
    const baseProfilePatch = {
      id: authedUser.id,
      email: googleUser.email,
      display_name: resolvedDisplayName,
      updated_at: nowIso,
      ...(importedAvatarKey ? { avatar_key: importedAvatarKey } : {}),
    };

    const { error: syncErr } = await admin.from("profiles").upsert({
      ...baseProfilePatch,
      auth_provider: "google",
      google_sub: googleUser.sub,
    });

    let profileSaveError = syncErr;
    if (syncErr && isMissingSchemaColumnError(syncErr)) {
      const { error: fallbackSyncErr } = await admin.from("profiles").upsert(baseProfilePatch);
      profileSaveError = fallbackSyncErr;
    }

    if (profileSaveError && importedAvatarKey) {
      await deleteObjectFromR2(importedAvatarKey).catch(() => {});
    } else if (!profileSaveError) {
      await Promise.all([
        invalidateUserProfileCache(authedUser.id),
        importedAvatarKey
          ? admin.auth.admin
              .updateUserById(authedUser.id, {
                user_metadata: {
                  ...authedMeta,
                  google_avatar_imported: true,
                },
              })
              .catch(() => {})
          : Promise.resolve(),
      ]);
    }

    let destination = safeNext;
    if (!safeNext.startsWith("/invite/") && !resolvedDisplayName) {
      destination =
        safeNext !== "/"
          ? `/onboarding?next=${encodeURIComponent(safeNext)}`
          : "/onboarding";
    }

    return redirectWithSessionAndCleanup(new URL(destination, origin), pendingCookies, request);
  } catch {
    return redirectWithSessionAndCleanup(
      `${origin}/login?next=${encodeURIComponent(safeNext)}&auth_error=oauth_failed`,
      [],
      request,
    );
  }
}


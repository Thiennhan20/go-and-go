import type { JWK, User } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { cache } from "react";
import { isRoomExpired } from "../../domain/room-expiry";
import type { GroupAccessPreview, GroupRole, Profile } from "../../domain/types";
import { getSiteUrl, getSupabaseServiceRoleKey, isSupabaseConfigured } from "../../env";
import { getCachedUserProfile, setCachedUserProfile } from "../../redis/app-cache";
import { runInBackground } from "../../server/background";
import { createPresignedR2Url } from "../../storage/r2";
import { verifyAdminDualKey } from "../../security/admin-auth";
import { formatBanMessage, getUserBanState } from "../../security/user-ban";
import { getRequestAppSettings } from "../app-settings";
import { createSupabaseAdminClient } from "../../supabase/admin";
import { SUPABASE_AUTH_COOKIE_RE } from "../../supabase/cookies";
import { createSupabaseServerClient } from "../../supabase/server";
import {
  extractUserAuthProvider,
  extractUserContactEmail,
  extractUserDisplayName,
} from "../../supabase/user-identity";
import { AppError } from "../repository";
import {
  AVATAR_URL_TTL,
  computeAvatarFlags,
  type DbGroupRow,
  mapGroup,
  mapRpcError,
  type ProfileMeta,
  signGroupCover,
} from "./mappers";

export type SupabaseServerClient = Awaited<ReturnType<typeof createSupabaseServerClient>>;

export type PublicRpcName = "rpc_preview_invite" | "rpc_lobby_room_stats";
export type ViewerRpcName =
  | "rpc_list_lobby_groups"
  | "rpc_get_lobby_group"
  | "rpc_public_profiles";
export type AuthenticatedRpcName =
  | "rpc_create_group"
  | "rpc_join_group_by_invite"
  | "rpc_join_public_group"
  | "rpc_set_group_password";

const JWKS_CACHE_TTL_MS = 10 * 60 * 1000;

interface CachedJwksEntry {
  url: string;
  keys: JWK[];
  fetchedAt: number;
}

const globalForJwks = globalThis as unknown as {
  __tddSupabaseJwks?: CachedJwksEntry;
  __tddSupabaseJwksInFlight?: Promise<CachedJwksEntry | null>;
};

async function hasSupabaseAuthCookie(): Promise<boolean> {
  try {
    const store = await cookies();
    return store
      .getAll()
      .some((cookie) => SUPABASE_AUTH_COOKIE_RE.test(cookie.name) && Boolean(cookie.value));
  } catch {
    return true;
  }
}

async function getCachedSupabaseJwks(): Promise<{ keys: JWK[] } | undefined> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  if (!supabaseUrl) return undefined;

  const now = Date.now();
  const cached = globalForJwks.__tddSupabaseJwks;
  if (cached && cached.url === supabaseUrl && now - cached.fetchedAt < JWKS_CACHE_TTL_MS) {
    return { keys: cached.keys };
  }

  const normalizedUrl = supabaseUrl.replace(/\/+$/, "");
  if (!globalForJwks.__tddSupabaseJwksInFlight) {
    globalForJwks.__tddSupabaseJwksInFlight = fetch(
      `${normalizedUrl}/auth/v1/.well-known/jwks.json`,
      { cache: "no-store" },
    )
      .then(async (res) => {
        if (!res.ok) return null;
        const body = (await res.json()) as { keys?: JWK[] };
        if (!Array.isArray(body.keys) || body.keys.length === 0) return null;
        const entry: CachedJwksEntry = {
          url: supabaseUrl,
          keys: body.keys,
          fetchedAt: Date.now(),
        };
        globalForJwks.__tddSupabaseJwks = entry;
        return entry;
      })
      .catch(() => null)
      .finally(() => {
        globalForJwks.__tddSupabaseJwksInFlight = undefined;
      });
  }

  const loaded = await globalForJwks.__tddSupabaseJwksInFlight;
  return loaded ? { keys: loaded.keys } : undefined;
}

export class SupabaseRepoContext {
  ensureConfigured() {
    if (!isSupabaseConfigured()) {
      throw new AppError(
        "SUPABASE_NOT_CONFIGURED",
        "Chưa cấu hình NEXT_PUBLIC_SUPABASE_URL và NEXT_PUBLIC_SUPABASE_ANON_KEY trong .env.local.",
        503,
      );
    }
  }

  readonly getServerClient = cache(() => createSupabaseServerClient());

  readonly getAdminClient = cache(() => {
    this.ensureConfigured();
    if (!getSupabaseServiceRoleKey()) {
      console.error("[SUPABASE_ADMIN] Missing SUPABASE_SERVICE_ROLE_KEY");
      throw new AppError(
        "SERVICE_UNAVAILABLE",
        "Kết nối máy chủ tạm thời chưa sẵn sàng.",
        503,
      );
    }
    return createSupabaseAdminClient();
  });

  callPublicRpc(fn: PublicRpcName, args: Record<string, unknown>) {
    return this.getAdminClient().rpc(fn, args);
  }

  callViewerRpc(
    fn: ViewerRpcName,
    args: Record<string, unknown>,
    viewerId: string | null,
  ) {
    return this.getAdminClient().rpc(fn, {
      ...args,
      p_viewer_id: viewerId,
    });
  }

  async callAuthenticatedRpc(
    fn: AuthenticatedRpcName,
    args: Record<string, unknown>,
  ) {
    const { user } = await this.requireUser();
    return this.getAdminClient().rpc(fn, {
      ...args,
      p_user_id: user.id,
    });
  }

  readonly readAuthContext = cache(async () => {
    const [supabase, hasAuthCookie] = await Promise.all([
      this.getServerClient(),
      hasSupabaseAuthCookie(),
    ]);

    if (!hasAuthCookie) {
      return { supabase, user: null, error: null, banStatus: null };
    }

    let resolvedUser: User | null = null;
    let resolvedError: unknown = null;

    try {
      const jwks = await getCachedSupabaseJwks();
      const { data, error } = await supabase.auth.getClaims(
        undefined,
        jwks ? { jwks } : undefined,
      );

      if (!error && !data?.claims) {
        return { supabase, user: null, error: null, banStatus: null };
      }

      const claims = data?.claims;
      if (
        !error &&
        claims?.sub &&
        !claims.is_anonymous &&
        claims.user_metadata?.email_verified === true
      ) {
        resolvedUser = {
          id: claims.sub,
          app_metadata: (claims.app_metadata as User["app_metadata"]) ?? {},
          user_metadata: (claims.user_metadata as User["user_metadata"]) ?? {},
          aud: typeof claims.aud === "string" ? claims.aud : "authenticated",
          email: typeof claims.email === "string" ? claims.email : undefined,
          role: typeof claims.role === "string" ? claims.role : undefined,
          email_confirmed_at: "verified",
          confirmed_at: "verified",
          is_anonymous: false,
          created_at: "",
        };
      }
    } catch {
      // Fall back to GoTrue network verification if local JWKS claim verification cannot complete
    }

    if (!resolvedUser) {
      const {
        data: { user },
        error,
      } = await supabase.auth.getUser();
      resolvedUser = user;
      resolvedError = error;
    }

    if (!resolvedUser) {
      return { supabase, user: null, error: resolvedError, banStatus: null };
    }

    const banStatus = await getUserBanState(resolvedUser.id);
    return { supabase, user: resolvedUser, error: resolvedError, banStatus };
  });

  async requireUser() {
    this.ensureConfigured();
    const { supabase, user, error, banStatus } = await this.readAuthContext();
    if (error || !user) {
      throw new AppError("UNAUTHORIZED", "Vui lòng đăng nhập để tiếp tục.", 401);
    }
    if (!user.email_confirmed_at) {
      throw new AppError(
        "EMAIL_NOT_VERIFIED",
        "Tài khoản chưa xác nhận email kích hoạt. Vui lòng kiểm tra hộp thư.",
        403,
      );
    }
    if (banStatus?.isBanned) {
      throw new AppError("ACCOUNT_BANNED", formatBanMessage(banStatus), 403);
    }
    const appSettings = await getRequestAppSettings();
    if (appSettings.maintenanceMode) {
      const adminCheck = await verifyAdminDualKey(user.id);
      if (!adminCheck) {
        throw new AppError("MAINTENANCE_MODE", appSettings.maintenanceMessage, 503);
      }
    }
    return { supabase, user };
  }

  buildAuthCallbackUrl(nextPath?: string): string {
    const baseUrl = getSiteUrl().replace(/\/+$/, "");
    const callbackUrl = new URL("/auth/callback", `${baseUrl}/`);
    const trimmedNext = nextPath?.trim();
    if (
      trimmedNext &&
      trimmedNext.startsWith("/") &&
      !trimmedNext.startsWith("//") &&
      trimmedNext !== "/"
    ) {
      callbackUrl.searchParams.set("next", trimmedNext);
    }
    return callbackUrl.toString();
  }

  async loadAndSyncProfileForUser(
    supabase: SupabaseServerClient,
    user: User,
    fallbackEmail?: string,
  ): Promise<Profile> {
    const metaDisplayName = extractUserDisplayName(user);
    const cachedProfile = await getCachedUserProfile(user.id);
    if (
      cachedProfile &&
      (cachedProfile.displayName.trim() || !metaDisplayName) &&
      (!fallbackEmail || cachedProfile.email.trim())
    ) {
      const adminCheck = await verifyAdminDualKey(user.id);
      return {
        ...cachedProfile,
        isAdmin: adminCheck ? true : undefined,
      };
    }

    const PROFILE_COLUMNS =
      "id, email, display_name, avatar_key, default_avatar_key, auth_provider, created_at";

    const { data: profileRow } = await supabase
      .from("profiles")
      .select(PROFILE_COLUMNS)
      .eq("id", user.id)
      .maybeSingle();

    const contactEmail = extractUserContactEmail(
      user,
      profileRow?.email as string | null | undefined,
      fallbackEmail,
    );
    const authProvider = extractUserAuthProvider(
      user,
      profileRow?.auth_provider as string | null | undefined,
    );

    let displayName = (profileRow?.display_name as string | null) ?? "";

    if (!displayName.trim() && metaDisplayName) {
      const trimmedMetaName = metaDisplayName.slice(0, 50);
      const { data: synced } = profileRow
        ? await supabase
            .from("profiles")
            .update({
              display_name: trimmedMetaName,
              updated_at: new Date().toISOString(),
            })
            .eq("id", user.id)
            .select(PROFILE_COLUMNS)
            .maybeSingle()
        : await supabase
            .from("profiles")
            .insert({
              id: user.id,
              email: contactEmail,
              display_name: trimmedMetaName,
              updated_at: new Date().toISOString(),
            })
            .select(PROFILE_COLUMNS)
            .maybeSingle();
      if (synced?.display_name) {
        displayName = synced.display_name;
      } else {
        displayName = trimmedMetaName;
      }
    }

    const avatarKey = (profileRow?.avatar_key as string | null) ?? null;
    const defaultAvatarKey = (profileRow?.default_avatar_key as string | null) ?? null;
    const [avatarUrl, adminCheck] = await Promise.all([
      avatarKey ? createPresignedR2Url(avatarKey, AVATAR_URL_TTL) : Promise.resolve(null),
      verifyAdminDualKey(user.id),
    ]);

    const cacheableProfile: Profile = {
      id: user.id,
      email: contactEmail,
      displayName,
      avatarUrl: avatarUrl || null,
      ...computeAvatarFlags(avatarKey, defaultAvatarKey),
      authProvider,
      createdAt: profileRow?.created_at ?? new Date().toISOString(),
    };

    runInBackground(() => setCachedUserProfile(cacheableProfile));

    return {
      ...cacheableProfile,
      isAdmin: adminCheck ? true : undefined,
    };
  }

  async fetchProfileMetaMap(
    userIds: string[],
    viewerId: string | null,
  ): Promise<Map<string, ProfileMeta>> {
    const map = new Map<string, ProfileMeta>();
    const unique = Array.from(new Set(userIds.filter(Boolean)));
    if (unique.length === 0) return map;

    type PublicProfileRow = {
      id: string;
      display_name: string | null;
      avatar_key: string | null;
    };

    const { data: rpcProfiles, error: rpcErr } = await this.callViewerRpc(
      "rpc_public_profiles",
      { p_user_ids: unique },
      viewerId,
    );

    const rows =
      !rpcErr && Array.isArray(rpcProfiles) ? (rpcProfiles as PublicProfileRow[]) : [];

    await Promise.all(
      rows.map(async (p) => {
        const avatarKey = p.avatar_key ?? null;
        const avatarUrl = avatarKey
          ? await createPresignedR2Url(avatarKey, AVATAR_URL_TTL)
          : null;
        map.set(p.id, {
          name: p.display_name || "Thành viên",
          avatarKey,
          avatarUrl: avatarUrl || null,
        });
      }),
    );

    return map;
  }

  private async fetchGroupAndMembership(
    supabase: SupabaseServerClient,
    groupId: string,
    userId: string | null,
  ) {
    const [{ data: rpcRows, error: grpErr }, { data: membership }] = await Promise.all([
      this.callViewerRpc("rpc_get_lobby_group", { p_group_id: groupId }, userId),
      userId
        ? supabase
            .from("group_members")
            .select("role")
            .eq("group_id", groupId)
            .eq("user_id", userId)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ]);

    const groupRow = (Array.isArray(rpcRows) ? rpcRows[0] : rpcRows) as DbGroupRow | null;
    return { groupRow, grpErr, membership };
  }

  readonly getReadableGroupContext = cache(async (groupId: string) => {
    this.ensureConfigured();
    const { supabase, user, banStatus } = await this.readAuthContext();
    const activeUserId = user && !banStatus?.isBanned ? user.id : null;
    const { groupRow, grpErr, membership } = await this.fetchGroupAndMembership(
      supabase,
      groupId,
      activeUserId,
    );

    if (grpErr) throw mapRpcError(grpErr);
    if (!groupRow) {
      throw new AppError("GROUP_NOT_FOUND", "Không tìm thấy phòng này.", 404);
    }

    const group = mapGroup(groupRow);
    const role = (membership?.role as GroupRole | undefined) ?? null;

    const isMember = role !== null;
    if (!isMember && isRoomExpired(group.expiresAt)) {
      throw new AppError(
        "ROOM_CLOSED",
        "Phòng này đã đóng trên sảnh công khai. Bạn cần link mời từ chủ phòng để tham gia.",
        403,
      );
    }
    if (group.visibility === "private" && !isMember) {
      throw new AppError(
        "FORBIDDEN",
        "Đây là phòng riêng tư, bạn cần nhập mật khẩu phòng hoặc mở từ link mời để tham gia.",
        403,
      );
    }

    return { supabase, groupRow, group, userId: activeUserId, role, isMember };
  });

  readonly getGroupAccessPreview = cache(
    async (groupId: string): Promise<GroupAccessPreview | null> => {
      this.ensureConfigured();
      const { supabase, user } = await this.readAuthContext();
      const { groupRow, grpErr, membership } = await this.fetchGroupAndMembership(
        supabase,
        groupId,
        user?.id ?? null,
      );

      if (grpErr || !groupRow) {
        return null;
      }

      const mapped = mapGroup(groupRow);
      const isMember = Boolean(membership?.role);

      if (isMember) {
        return {
          status: "accessible",
          groupId: mapped.id,
          name: mapped.name,
          isOwner: membership?.role === "owner",
        };
      }

      if (isRoomExpired(mapped.expiresAt)) {
        return {
          status: "closed_expired",
          groupId: mapped.id,
        };
      }

      if (mapped.visibility === "public") {
        return {
          status: "accessible",
          groupId: mapped.id,
          name: mapped.name,
          isOwner: false,
        };
      }

      const [signedGroup, profileMap] = await Promise.all([
        signGroupCover(mapped, groupRow.cover_storage_path),
        this.fetchProfileMetaMap([mapped.createdBy], user?.id ?? null),
      ]);
      const creatorMeta = profileMap.get(mapped.createdBy);

      return {
        status: "locked_private",
        groupId: signedGroup.id,
        name: signedGroup.name,
        coverImageUrl: signedGroup.coverImageUrl,
        creatorName: creatorMeta?.name || "Thành viên",
        creatorAvatarUrl: creatorMeta?.avatarUrl ?? null,
        expiresAt: signedGroup.expiresAt,
        hasPassword: Boolean(signedGroup.hasPassword),
      };
    },
  );

  async requireMemberRole(groupId: string): Promise<{
    supabase: SupabaseServerClient;
    userId: string;
    role: GroupRole;
  }> {
    const { supabase, user } = await this.requireUser();
    const { data, error } = await supabase
      .from("group_members")
      .select("role")
      .eq("group_id", groupId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (error) {
      throw mapRpcError(error);
    }
    if (!data) {
      throw new AppError(
        "FORBIDDEN",
        "Bạn chưa tham gia phòng này nên không có quyền thao tác.",
        403,
      );
    }
    return { supabase, userId: user.id, role: data.role as GroupRole };
  }
}


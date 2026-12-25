import type { Group, PaginatedResult, Profile, PublicPhotoFeedItem } from "../domain/types";
import type { ProfileMeta } from "../data/supabase/mappers";
import type { ActiveSeasonalPayload } from "../seasonal/schema";
import {
  redisAcquireLock,
  redisBumpNamespaceVersion,
  redisDeleteKeys,
  redisGetJson,
  redisGetNamespaceVersion,
  redisGetTtl,
  redisMGetJson,
  redisSetJson,
} from "./client";
import {
  unwrapVersionedEnvelope,
  writeVersionedEnvelopeIfFresh,
} from "./versioned-envelope";

const LOBBY_PAGE1_CACHE_KEY = "cache:lobby:base:v6:p1:lim8";
const LOBBY_VERSION_KEY = "cache:lobby:ver:v1";
const LOBBY_WARM_LOCK_KEY = "lock:lobby:warm:v1";
const LOBBY_WARM_LOCK_TTL_SECONDS = 25;
const LOBBY_CACHE_TTL_SECONDS = 360;

const FEED_VERSION_KEY = "cache:feed:ver:v1";
const FEED_CACHE_TTL_SECONDS = 300;

const PROFILE_CACHE_TTL_SECONDS = 300;

const SEASONAL_ACTIVE_CACHE_KEY = "cache:seasonal:active:v1";
const SEASONAL_ACTIVE_CACHE_TTL_SECONDS = 900;

const APP_SETTINGS_CACHE_KEY = "cache:app:settings:v1";
const APP_SETTINGS_CACHE_TTL_SECONDS = 60;

const ADMIN_DASHBOARD_CACHE_KEY = "cache:admin:dashboard:v1";
const ADMIN_DASHBOARD_CACHE_TTL_SECONDS = 30;

const USER_BAN_CACHE_TTL_SECONDS = 300;

export interface CachedUserBanState {
  bannedUntil: string | null;
  reason: string | null;
  deletedAt?: string | null;
}

export interface CachedLobbyStats {
  memberCount: number;
  photoCount: number;
  likeCount: number;
  commentCount: number;
}

export interface CachedLobbyBasePayload {
  groups: Group[];
  creators: Array<[string, ProfileMeta]>;
  stats: Array<[string, CachedLobbyStats]>;
}

export interface CachedLobbyBasePagePayload extends CachedLobbyBasePayload {
  nextCursor: string | null;
  hasMore: boolean;
  version?: number;
}

export async function getCachedLobbyPage1(): Promise<{
  payload: CachedLobbyBasePagePayload | null;
  version: number;
}> {
  const [rawVersion, rawPayload] = await redisMGetJson<
    number | string | CachedLobbyBasePagePayload
  >([LOBBY_VERSION_KEY, LOBBY_PAGE1_CACHE_KEY]);
  const unwrapped = unwrapVersionedEnvelope<CachedLobbyBasePagePayload>(
    rawVersion,
    rawPayload,
  );
  if (!unwrapped.value || !("groups" in unwrapped.value)) {
    return { payload: null, version: unwrapped.version };
  }
  return { payload: unwrapped.value, version: unwrapped.version };
}

export async function setCachedLobbyPage1(
  payload: CachedLobbyBasePagePayload,
  expectedVersion?: number,
): Promise<void> {
  await writeVersionedEnvelopeIfFresh({
    expectedVersion,
    getVersion: () => redisGetNamespaceVersion(LOBBY_VERSION_KEY),
    setJson: (targetVersion) =>
      redisSetJson(
        LOBBY_PAGE1_CACHE_KEY,
        { ...payload, version: targetVersion },
        LOBBY_CACHE_TTL_SECONDS,
      ),
  });
}

export async function acquireLobbyWarmLock(): Promise<boolean> {
  return redisAcquireLock(LOBBY_WARM_LOCK_KEY, LOBBY_WARM_LOCK_TTL_SECONDS);
}

export async function getLobbyVersion(): Promise<number> {
  return redisGetNamespaceVersion(LOBBY_VERSION_KEY);
}

export async function invalidateLobbyCache(): Promise<void> {
  await Promise.all([
    redisBumpNamespaceVersion(LOBBY_VERSION_KEY),
    redisDeleteKeys(LOBBY_PAGE1_CACHE_KEY),
  ]);
}

export async function getLobbyPage1RemainingTtl(): Promise<number | null> {
  return redisGetTtl(LOBBY_PAGE1_CACHE_KEY);
}

function buildUserProfileCacheKey(userId: string): string {
  return `cache:profile:v2:${userId}`;
}

export async function getCachedUserProfile(userId: string): Promise<Profile | null> {
  return redisGetJson<Profile>(buildUserProfileCacheKey(userId));
}

export async function setCachedUserProfile(profile: Profile): Promise<void> {
  await redisSetJson(buildUserProfileCacheKey(profile.id), profile, PROFILE_CACHE_TTL_SECONDS);
}

export async function invalidateUserProfileCache(userId: string): Promise<void> {
  await redisDeleteKeys(buildUserProfileCacheKey(userId));
}

interface CachedVersionedFeedPage1 {
  version: number;
  page: PaginatedResult<PublicPhotoFeedItem>;
}

function buildUserFeedPage1EnvelopeKey(userId: string): string {
  return `cache:feed:p1:v4:lim12:user:${userId}`;
}

export async function getCachedUserPhotoFeedPage1(
  userId: string,
): Promise<{ page: PaginatedResult<PublicPhotoFeedItem> | null; version: number }> {
  const [rawVersion, rawEnvelope] = await redisMGetJson<
    number | string | CachedVersionedFeedPage1
  >([FEED_VERSION_KEY, buildUserFeedPage1EnvelopeKey(userId)]);

  const unwrapped = unwrapVersionedEnvelope<PaginatedResult<PublicPhotoFeedItem>>(
    rawVersion,
    rawEnvelope,
  );
  return { page: unwrapped.value, version: unwrapped.version };
}

export async function setCachedUserPhotoFeedPage1(
  userId: string,
  page: PaginatedResult<PublicPhotoFeedItem>,
  expectedVersion?: number,
): Promise<void> {
  await writeVersionedEnvelopeIfFresh({
    expectedVersion,
    getVersion: () => redisGetNamespaceVersion(FEED_VERSION_KEY),
    setJson: (targetVersion) => {
      const envelope: CachedVersionedFeedPage1 = { version: targetVersion, page };
      return redisSetJson(
        buildUserFeedPage1EnvelopeKey(userId),
        envelope,
        FEED_CACHE_TTL_SECONDS,
      );
    },
  });
}

export async function invalidateUserFeedCache(userId: string): Promise<void> {
  if (!userId) return;
  await redisDeleteKeys(buildUserFeedPage1EnvelopeKey(userId));
}

export async function invalidatePublicFeedCache(): Promise<void> {
  await redisBumpNamespaceVersion(FEED_VERSION_KEY);
}

export async function getCachedAdminDashboardStats<T>(): Promise<T | null> {
  return redisGetJson<T>(ADMIN_DASHBOARD_CACHE_KEY);
}

export async function setCachedAdminDashboardStats<T>(stats: T): Promise<void> {
  await redisSetJson(ADMIN_DASHBOARD_CACHE_KEY, stats, ADMIN_DASHBOARD_CACHE_TTL_SECONDS);
}

export async function invalidateAdminDashboardCache(): Promise<void> {
  await redisDeleteKeys(ADMIN_DASHBOARD_CACHE_KEY);
}

export async function invalidatePublicCaches(options: {
  lobby?: boolean;
  feed?: boolean;
}): Promise<void> {
  const tasks: Promise<void>[] = [invalidateAdminDashboardCache()];
  if (options.lobby) tasks.push(invalidateLobbyCache());
  if (options.feed) tasks.push(invalidatePublicFeedCache());
  await Promise.all(tasks);
}

export async function getCachedActiveSeasonal(): Promise<ActiveSeasonalPayload | null> {
  return redisGetJson<ActiveSeasonalPayload>(SEASONAL_ACTIVE_CACHE_KEY);
}

export async function setCachedActiveSeasonal(
  payload: ActiveSeasonalPayload,
  ttlSeconds: number = SEASONAL_ACTIVE_CACHE_TTL_SECONDS,
): Promise<void> {
  await redisSetJson(
    SEASONAL_ACTIVE_CACHE_KEY,
    payload,
    Math.max(5, Math.floor(ttlSeconds)),
  );
}

export async function invalidateActiveSeasonalCache(): Promise<void> {
  await redisDeleteKeys(SEASONAL_ACTIVE_CACHE_KEY);
}

export async function getCachedAppSettings<T>(): Promise<T | null> {
  return redisGetJson<T>(APP_SETTINGS_CACHE_KEY);
}

export async function setCachedAppSettings<T>(settings: T): Promise<void> {
  await redisSetJson(APP_SETTINGS_CACHE_KEY, settings, APP_SETTINGS_CACHE_TTL_SECONDS);
}

export async function invalidateAppSettingsCache(): Promise<void> {
  await redisDeleteKeys(APP_SETTINGS_CACHE_KEY);
}

function buildUserBanCacheKey(userId: string): string {
  return `cache:user:ban:v1:${userId}`;
}

export async function getCachedUserBanState(
  userId: string,
): Promise<CachedUserBanState | null> {
  return redisGetJson<CachedUserBanState>(buildUserBanCacheKey(userId));
}

export async function setCachedUserBanState(
  userId: string,
  state: CachedUserBanState,
): Promise<void> {
  await redisSetJson(buildUserBanCacheKey(userId), state, USER_BAN_CACHE_TTL_SECONDS);
}

export async function invalidateUserBanCache(userId: string): Promise<void> {
  await redisDeleteKeys(buildUserBanCacheKey(userId));
}

export async function invalidateAllAppCaches(): Promise<void> {
  await Promise.all([
    invalidateLobbyCache(),
    invalidatePublicFeedCache(),
    invalidateActiveSeasonalCache(),
    invalidateAppSettingsCache(),
    invalidateAdminDashboardCache(),
  ]);
}


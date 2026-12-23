import type { Group, PaginatedResult, Profile, PublicPhotoFeedItem } from "../domain/types";
import type { ProfileMeta } from "../data/supabase/mappers";
import type { ActiveSeasonalPayload } from "../seasonal/schema";
import {
  redisBumpNamespaceVersion,
  redisDeleteKeys,
  redisGetJson,
  redisGetNamespaceVersion,
  redisGetTtl,
  redisMGetJson,
  redisSetJson,
} from "./client";

const LOBBY_PAGE1_CACHE_KEY = "cache:lobby:base:v5:p1:lim8";
const LOBBY_CACHE_TTL_SECONDS = 360;

const FEED_VERSION_KEY = "cache:feed:ver:v1";
const FEED_CACHE_TTL_SECONDS = 300;

const PROFILE_CACHE_TTL_SECONDS = 300;

const SEASONAL_ACTIVE_CACHE_KEY = "cache:seasonal:active:v1";
const SEASONAL_ACTIVE_CACHE_TTL_SECONDS = 900;

const APP_SETTINGS_CACHE_KEY = "cache:app:settings:v1";
const APP_SETTINGS_CACHE_TTL_SECONDS = 60;

const USER_BAN_CACHE_TTL_SECONDS = 300;

export interface CachedUserBanState {
  bannedUntil: string | null;
  reason: string | null;
}

export interface CachedLobbyStats {
  memberCount: number;
  photoCount: number;
  likeCount: number;
  commentCount: number;
}

export interface CachedLobbyPollSummary {
  status: "open" | "finalized" | "expired" | "none";
  expiresAt: string | null;
}

export interface CachedLobbyBasePayload {
  groups: Group[];
  creators: Array<[string, ProfileMeta]>;
  latestPolls: Array<[string, CachedLobbyPollSummary]>;
  stats: Array<[string, CachedLobbyStats]>;
}

export interface CachedLobbyBasePagePayload extends CachedLobbyBasePayload {
  nextCursor: string | null;
  hasMore: boolean;
}

export async function getCachedLobbyPage1(): Promise<CachedLobbyBasePagePayload | null> {
  return redisGetJson<CachedLobbyBasePagePayload>(LOBBY_PAGE1_CACHE_KEY);
}

export async function setCachedLobbyPage1(payload: CachedLobbyBasePagePayload): Promise<void> {
  await redisSetJson(LOBBY_PAGE1_CACHE_KEY, payload, LOBBY_CACHE_TTL_SECONDS);
}

export async function invalidateLobbyCache(): Promise<void> {
  await redisDeleteKeys(LOBBY_PAGE1_CACHE_KEY);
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

function parseNamespaceVersion(raw: unknown): number {
  const parsed = Number(raw ?? 0);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 0;
}

function buildUserFeedPage1EnvelopeKey(userId: string): string {
  return `cache:feed:p1:v3:lim12:user:${userId}`;
}

export async function getCachedUserPhotoFeedPage1(
  userId: string,
): Promise<PaginatedResult<PublicPhotoFeedItem> | null> {
  const [rawVersion, rawEnvelope] = await redisMGetJson<
    number | string | CachedVersionedFeedPage1
  >([FEED_VERSION_KEY, buildUserFeedPage1EnvelopeKey(userId)]);

  if (!rawEnvelope || typeof rawEnvelope !== "object" || !("page" in rawEnvelope)) {
    return null;
  }

  const currentVersion = parseNamespaceVersion(rawVersion);
  if (rawEnvelope.version !== currentVersion) {
    return null;
  }

  return rawEnvelope.page;
}

export async function setCachedUserPhotoFeedPage1(
  userId: string,
  page: PaginatedResult<PublicPhotoFeedItem>,
): Promise<void> {
  const version = await redisGetNamespaceVersion(FEED_VERSION_KEY);
  const envelope: CachedVersionedFeedPage1 = { version, page };
  await redisSetJson(
    buildUserFeedPage1EnvelopeKey(userId),
    envelope,
    FEED_CACHE_TTL_SECONDS,
  );
}

export async function invalidatePublicFeedCache(): Promise<void> {
  await redisBumpNamespaceVersion(FEED_VERSION_KEY);
}

export async function invalidatePublicCaches(options: {
  lobby?: boolean;
  feed?: boolean;
}): Promise<void> {
  const tasks: Promise<void>[] = [];
  if (options.lobby) tasks.push(invalidateLobbyCache());
  if (options.feed) tasks.push(invalidatePublicFeedCache());
  if (tasks.length > 0) {
    await Promise.all(tasks);
  }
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
  ]);
}


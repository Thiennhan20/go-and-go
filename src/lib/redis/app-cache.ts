import type { Group, PaginatedResult, Profile, PublicPhotoFeedItem } from "../domain/types";
import type { ProfileMeta } from "../data/supabase/mappers";
import {
  redisBumpNamespaceVersion,
  redisDeleteKeys,
  redisGetJson,
  redisGetNamespaceVersion,
  redisGetTtl,
  redisMGetJson,
  redisSetJson,
} from "./client";

const LOBBY_BASE_CACHE_KEY = "cache:lobby:base:v1";
const LOBBY_PAGE1_CACHE_KEY = "cache:lobby:base:v2:p1:lim8";
const LOBBY_CACHE_TTL_SECONDS = 360;

const FEED_VERSION_KEY = "cache:feed:ver:v1";
const FEED_CACHE_TTL_SECONDS = 300;

const PROFILE_CACHE_TTL_SECONDS = 300;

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

export async function getCachedLobbyBase(): Promise<CachedLobbyBasePayload | null> {
  return redisGetJson<CachedLobbyBasePayload>(LOBBY_BASE_CACHE_KEY);
}

export async function setCachedLobbyBase(payload: CachedLobbyBasePayload): Promise<void> {
  await redisSetJson(LOBBY_BASE_CACHE_KEY, payload, LOBBY_CACHE_TTL_SECONDS);
}

export async function getCachedLobbyPage1(): Promise<CachedLobbyBasePagePayload | null> {
  return redisGetJson<CachedLobbyBasePagePayload>(LOBBY_PAGE1_CACHE_KEY);
}

export async function setCachedLobbyPage1(payload: CachedLobbyBasePagePayload): Promise<void> {
  await redisSetJson(LOBBY_PAGE1_CACHE_KEY, payload, LOBBY_CACHE_TTL_SECONDS);
}

export async function invalidateLobbyCache(): Promise<void> {
  await redisDeleteKeys(LOBBY_BASE_CACHE_KEY, LOBBY_PAGE1_CACHE_KEY);
}

export async function getLobbyPage1RemainingTtl(): Promise<number | null> {
  return redisGetTtl(LOBBY_PAGE1_CACHE_KEY);
}

function buildUserProfileCacheKey(userId: string): string {
  return `cache:profile:v1:${userId}`;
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

function buildUserFeedCacheKey(version: number, userId: string): string {
  return `cache:feed:v${version}:user:${userId}`;
}

function buildUserFeedPage1EnvelopeKey(userId: string): string {
  return `cache:feed:p1:lim12:user:${userId}`;
}

export async function getCachedUserPhotoFeed(userId: string): Promise<PublicPhotoFeedItem[] | null> {
  const version = await redisGetNamespaceVersion(FEED_VERSION_KEY);
  return redisGetJson<PublicPhotoFeedItem[]>(buildUserFeedCacheKey(version, userId));
}

export async function setCachedUserPhotoFeed(
  userId: string,
  items: PublicPhotoFeedItem[],
): Promise<void> {
  const version = await redisGetNamespaceVersion(FEED_VERSION_KEY);
  await redisSetJson(buildUserFeedCacheKey(version, userId), items, FEED_CACHE_TTL_SECONDS);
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


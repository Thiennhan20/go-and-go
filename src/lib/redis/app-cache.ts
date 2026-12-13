import type { Group, PaginatedResult, PublicPhotoFeedItem } from "../domain/types";
import type { ProfileMeta } from "../data/supabase/mappers";
import {
  redisBumpNamespaceVersion,
  redisDeleteKeys,
  redisGetJson,
  redisGetNamespaceVersion,
  redisSetJson,
} from "./client";

const LOBBY_BASE_CACHE_KEY = "cache:lobby:base:v1";
const LOBBY_PAGE1_CACHE_KEY = "cache:lobby:base:v2:p1:lim8";
const LOBBY_CACHE_TTL_SECONDS = 25;

const FEED_VERSION_KEY = "cache:feed:ver:v1";
const FEED_CACHE_TTL_SECONDS = 25;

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

function buildUserFeedCacheKey(version: number, userId: string): string {
  return `cache:feed:v${version}:user:${userId}`;
}

function buildUserFeedPage1CacheKey(version: number, userId: string): string {
  return `cache:feed:v${version}:user:${userId}:p1:lim12`;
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
  const version = await redisGetNamespaceVersion(FEED_VERSION_KEY);
  return redisGetJson<PaginatedResult<PublicPhotoFeedItem>>(
    buildUserFeedPage1CacheKey(version, userId),
  );
}

export async function setCachedUserPhotoFeedPage1(
  userId: string,
  page: PaginatedResult<PublicPhotoFeedItem>,
): Promise<void> {
  const version = await redisGetNamespaceVersion(FEED_VERSION_KEY);
  await redisSetJson(
    buildUserFeedPage1CacheKey(version, userId),
    page,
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


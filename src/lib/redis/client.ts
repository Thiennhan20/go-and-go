import { Redis } from "@upstash/redis/cloudflare";
import { getUpstashRedisConfig } from "../env";

const REDIS_TIMEOUT_MS = 1200;

interface CachedClientState {
  cacheKey: string;
  client: Redis;
}

const globalForRedis = globalThis as unknown as {
  __tddUpstashRedis?: CachedClientState;
};

/**
 * Trả về Upstash REST client dùng chung (an toàn trên cả Node.js và Cloudflare Workers).
 * Nếu chưa cấu hình biến môi trường Upstash, trả về null để hệ thống tự fallback mượt mà.
 */
export function getRedisClient(): Redis | null {
  const config = getUpstashRedisConfig();
  if (!config) {
    return null;
  }

  const nextCacheKey = `${config.url}\n${config.token}`;
  const existing = globalForRedis.__tddUpstashRedis;
  if (existing && existing.cacheKey === nextCacheKey) {
    return existing.client;
  }

  const client = new Redis({
    url: config.url,
    token: config.token,
    retry: {
      retries: 1,
      backoff: () => 50,
    },
    signal: () => AbortSignal.timeout(REDIS_TIMEOUT_MS),
  });

  globalForRedis.__tddUpstashRedis = { cacheKey: nextCacheKey, client };
  return client;
}

export async function redisGetJson<T>(key: string): Promise<T | null> {
  const redis = getRedisClient();
  if (!redis) return null;
  try {
    const value = await redis.get<T>(key);
    return value ?? null;
  } catch {
    return null;
  }
}

export async function redisSetJson<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
  const redis = getRedisClient();
  if (!redis) return;
  try {
    await redis.set(key, value, { ex: Math.max(1, Math.floor(ttlSeconds)) });
  } catch {
    // Cache ghi thất bại không được phép làm gián đoạn luồng chính
  }
}

export async function redisMGetJson<T>(keys: string[]): Promise<Array<T | null>> {
  if (keys.length === 0) return [];
  const redis = getRedisClient();
  if (!redis) return keys.map(() => null);
  try {
    const values = await redis.mget<Array<T | null>>(...keys);
    return Array.isArray(values) ? values : keys.map(() => null);
  } catch {
    return keys.map(() => null);
  }
}

export async function redisSetManyJson<T>(
  entries: Array<{ key: string; value: T; ttlSeconds: number }>,
): Promise<void> {
  if (entries.length === 0) return;
  const redis = getRedisClient();
  if (!redis) return;
  try {
    const pipeline = redis.pipeline();
    for (const entry of entries) {
      pipeline.set(entry.key, entry.value, { ex: Math.max(1, Math.floor(entry.ttlSeconds)) });
    }
    await pipeline.exec();
  } catch {
    // Bỏ qua lỗi cache để giữ độ ổn định của request chính
  }
}

export async function redisDeleteKeys(...keys: string[]): Promise<void> {
  const filtered = keys.filter(Boolean);
  if (filtered.length === 0) return;
  const redis = getRedisClient();
  if (!redis) return;
  try {
    await redis.del(...filtered);
  } catch {
    // Bỏ qua lỗi xóa cache tạm thời
  }
}

export async function redisGetTtl(key: string): Promise<number | null> {
  const redis = getRedisClient();
  if (!redis) return null;
  try {
    const ttl = await redis.ttl(key);
    return typeof ttl === "number" ? ttl : null;
  } catch {
    return null;
  }
}

export async function redisGetNamespaceVersion(versionKey: string): Promise<number> {
  const redis = getRedisClient();
  if (!redis) return 0;
  try {
    const raw = await redis.get<number | string>(versionKey);
    const parsed = Number(raw ?? 0);
    return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 0;
  } catch {
    return 0;
  }
}

export async function redisBumpNamespaceVersion(versionKey: string): Promise<void> {
  const redis = getRedisClient();
  if (!redis) return;
  try {
    await redis.incr(versionKey);
  } catch {
    // Bỏ qua lỗi cache khi Redis tạm thời gián đoạn
  }
}

/**
 * Khóa phân tán ngắn hạn (NX + EX) tránh chạy trùng Cron hoặc thao tác sinh AI.
 * Nếu chưa cấu hình Redis thì trả true để không chặn luồng chính.
 */
export async function redisAcquireLock(key: string, ttlSeconds: number): Promise<boolean> {
  const redis = getRedisClient();
  if (!redis) return true;
  try {
    const result = await redis.set(key, "1", {
      nx: true,
      ex: Math.max(5, Math.floor(ttlSeconds)),
    });
    return result === "OK";
  } catch {
    return true;
  }
}


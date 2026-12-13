import { getRedisClient } from "../redis/client";

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
  remaining: number;
}

interface BucketState {
  timestamps: number[];
}

const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]
local cutoff = now - window

redis.call('ZREMRANGEBYSCORE', key, '-inf', cutoff)
local count = redis.call('ZCARD', key)

if count >= limit then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local retry = 1
  if oldest[2] then
    retry = math.max(1, math.ceil((tonumber(oldest[2]) + window - now) / 1000))
  end
  redis.call('PEXPIRE', key, window)
  return { 0, retry, 0 }
end

redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, window)
return { 1, 0, math.max(0, limit - count - 1) }
`;

const globalForRateLimit = globalThis as unknown as {
  __tddRateLimitStore?: Map<string, BucketState>;
};

function getMemoryStore(): Map<string, BucketState> {
  if (!globalForRateLimit.__tddRateLimitStore) {
    globalForRateLimit.__tddRateLimitStore = new Map();
  }
  return globalForRateLimit.__tddRateLimitStore;
}

function checkMemorySlidingRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number,
  nowMs: number,
): RateLimitResult {
  const store = getMemoryStore();
  const cutoff = nowMs - windowMs;
  const current = store.get(key) ?? { timestamps: [] };
  const active = current.timestamps.filter((t) => t > cutoff);

  if (active.length >= maxRequests) {
    const oldest = active[0];
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
    store.set(key, { timestamps: active });
    return { allowed: false, retryAfterSeconds, remaining: 0 };
  }

  active.push(nowMs);
  store.set(key, { timestamps: active });
  return {
    allowed: true,
    retryAfterSeconds: 0,
    remaining: Math.max(0, maxRequests - active.length),
  };
}

/**
 * Giới hạn tần suất theo sliding window.
 * Ưu tiên dùng Upstash Redis toàn cầu giữa mọi Cloudflare Worker isolate;
 * nếu chưa cấu hình Upstash hoặc Redis tạm thời lỗi mạng sẽ tự fallback về bộ nhớ cục bộ.
 */
export async function checkSlidingRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number,
  nowMs: number = Date.now(),
): Promise<RateLimitResult> {
  if (maxRequests <= 0 || windowMs <= 0) {
    return { allowed: true, retryAfterSeconds: 0, remaining: 0 };
  }

  const redis = getRedisClient();
  if (!redis) {
    return checkMemorySlidingRateLimit(key, maxRequests, windowMs, nowMs);
  }

  try {
    const member = `${nowMs}:${globalThis.crypto.randomUUID()}`;
    const raw = await redis.eval<(string | number)[], [number, number, number]>(
      SLIDING_WINDOW_LUA,
      [`rl:${key}`],
      [nowMs, windowMs, maxRequests, member],
    );

    if (
      Array.isArray(raw) &&
      raw.length >= 3 &&
      Number.isFinite(Number(raw[0])) &&
      Number.isFinite(Number(raw[1])) &&
      Number.isFinite(Number(raw[2]))
    ) {
      return {
        allowed: Number(raw[0]) === 1,
        retryAfterSeconds: Math.max(0, Number(raw[1])),
        remaining: Math.max(0, Number(raw[2])),
      };
    }
  } catch {
    // Rơi về bộ nhớ cục bộ để tránh chặn người dùng thật khi Upstash gặp sự cố
  }

  return checkMemorySlidingRateLimit(key, maxRequests, windowMs, nowMs);
}

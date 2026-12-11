interface BucketState {
  timestamps: number[];
}

const globalForRateLimit = globalThis as unknown as {
  __tddRateLimitStore?: Map<string, BucketState>;
};

function getStore(): Map<string, BucketState> {
  if (!globalForRateLimit.__tddRateLimitStore) {
    globalForRateLimit.__tddRateLimitStore = new Map();
  }
  return globalForRateLimit.__tddRateLimitStore;
}

export function checkSlidingRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number,
  nowMs: number = Date.now(),
): { allowed: boolean; retryAfterSeconds: number; remaining: number } {
  const store = getStore();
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


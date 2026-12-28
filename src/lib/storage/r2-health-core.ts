export type R2HealthStatus = "unconfigured" | "ok" | "degraded" | "error";

interface CachedR2Health {
  cacheKey: string;
  status: R2HealthStatus;
  checkedAtMs: number;
}

const DEFAULT_CACHE_TTL_MS = 60_000;
const DEFAULT_TIMEOUT_MS = 2_500;

export function createR2HealthChecker() {
  let cached: CachedR2Health | null = null;

  return async function checkR2BucketHealthWithDeps(params: {
    cacheKey: string | null;
    probe: (timeoutMs: number) => Promise<number>;
    timeoutMs?: number;
    cacheTtlMs?: number;
    nowMs?: number;
    bypassCache?: boolean;
  }): Promise<R2HealthStatus> {
    if (!params.cacheKey) {
      return "unconfigured";
    }

    const nowMs = params.nowMs ?? Date.now();
    const cacheTtlMs = Math.max(0, params.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS);
    const timeoutMs = Math.max(300, Math.min(10_000, params.timeoutMs ?? DEFAULT_TIMEOUT_MS));

    if (
      !params.bypassCache &&
      cached &&
      cached.cacheKey === params.cacheKey &&
      nowMs - cached.checkedAtMs < cacheTtlMs
    ) {
      return cached.status;
    }

    let status: R2HealthStatus;
    try {
      const httpStatus = await params.probe(timeoutMs);
      if (httpStatus >= 200 && httpStatus < 300) {
        status = "ok";
      } else if (httpStatus >= 500 || httpStatus === 429) {
        status = "degraded";
      } else {
        // 401/403/404... cấu hình key/bucket sai
        status = "error";
      }
    } catch {
      status = "error";
    }

    cached = {
      cacheKey: params.cacheKey,
      status,
      checkedAtMs: nowMs,
    };
    return status;
  };
}


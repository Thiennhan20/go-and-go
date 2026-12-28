import { SupabaseRepoContext } from "@/lib/data/supabase/context";
import { warmLobbyPage1CacheIfStale } from "@/lib/data/supabase/rooms";
import { isSupabaseConfigured } from "@/lib/env";
import { getRedisClient } from "@/lib/redis/client";
import { noStoreJson } from "@/lib/security/http";
import { runInBackground } from "@/lib/server/background";
import { checkR2BucketHealth } from "@/lib/storage/r2";

type DependencyStatus = "ok" | "unconfigured" | "degraded" | "error";

const DB_HEALTH_TIMEOUT_MS = 3_000;

export async function GET() {
  const startedAt = Date.now();
  const repoCtx = new SupabaseRepoContext();

  const [supabaseStatus, redisStatus, storageStatus] = await Promise.all([
    (async (): Promise<DependencyStatus> => {
      if (!isSupabaseConfigured()) return "unconfigured";
      let timeoutId: ReturnType<typeof setTimeout> | null = null;
      try {
        const timeoutPromise = new Promise<{ error: Error }>((_, reject) => {
          timeoutId = setTimeout(
            () => reject(new Error("DB_HEALTH_TIMEOUT")),
            DB_HEALTH_TIMEOUT_MS,
          );
        });
        const rpcPromise = repoCtx.callViewerRpc(
          "rpc_list_lobby_groups",
          { p_show_expired: false, p_limit: 1 },
          null,
        );
        const { error } = await Promise.race([rpcPromise, timeoutPromise]);
        return error ? "error" : "ok";
      } catch {
        return "error";
      } finally {
        if (timeoutId) clearTimeout(timeoutId);
      }
    })(),
    (async (): Promise<DependencyStatus> => {
      const redis = getRedisClient();
      if (!redis) return "unconfigured";
      try {
        const pong = await redis.ping();
        return pong === "PONG" ? "ok" : "degraded";
      } catch {
        return "degraded";
      }
    })(),
    checkR2BucketHealth({ timeoutMs: 2_500, cacheTtlMs: 60_000 }),
  ]);

  if (supabaseStatus === "ok" && redisStatus === "ok") {
    runInBackground(() => warmLobbyPage1CacheIfStale(repoCtx));
  }

  const unhealthy =
    supabaseStatus === "error" ||
    supabaseStatus === "unconfigured" ||
    storageStatus === "error";
  const degraded =
    !unhealthy &&
    (redisStatus === "degraded" ||
      storageStatus === "degraded" ||
      storageStatus === "unconfigured");

  return noStoreJson(
    {
      ok: !unhealthy,
      status: unhealthy ? "unhealthy" : degraded ? "degraded" : "ok",
      checks: {
        app: "ok",
        database: supabaseStatus,
        cache: redisStatus,
        storage: storageStatus,
      },
      latencyMs: Math.max(0, Date.now() - startedAt),
      timestamp: new Date().toISOString(),
    },
    { status: unhealthy ? 503 : 200 },
  );
}


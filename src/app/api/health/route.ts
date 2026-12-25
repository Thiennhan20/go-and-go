import { SupabaseRepoContext } from "@/lib/data/supabase/context";
import { warmLobbyPage1CacheIfStale } from "@/lib/data/supabase/rooms";
import { isR2Configured, isSupabaseConfigured } from "@/lib/env";
import { getRedisClient } from "@/lib/redis/client";
import { noStoreJson } from "@/lib/security/http";
import { runInBackground } from "@/lib/server/background";

type DependencyStatus = "ok" | "unconfigured" | "degraded" | "error";

export async function GET() {
  const startedAt = Date.now();
  const repoCtx = new SupabaseRepoContext();

  const [supabaseStatus, redisStatus] = await Promise.all([
    (async (): Promise<DependencyStatus> => {
      if (!isSupabaseConfigured()) return "unconfigured";
      try {
        const { error } = await repoCtx.callViewerRpc(
          "rpc_list_lobby_groups",
          { p_show_expired: false, p_limit: 1 },
          null,
        );
        return error ? "error" : "ok";
      } catch {
        return "error";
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
  ]);

  const storageStatus: DependencyStatus = isR2Configured() ? "ok" : "unconfigured";

  if (supabaseStatus === "ok" && redisStatus === "ok") {
    runInBackground(() => warmLobbyPage1CacheIfStale(repoCtx));
  }

  const unhealthy = supabaseStatus === "error" || supabaseStatus === "unconfigured";
  const degraded =
    !unhealthy && (redisStatus === "degraded" || storageStatus === "unconfigured");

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


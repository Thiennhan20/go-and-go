import { isMissingDbObjectError, SupabaseRepoContext } from "@/lib/data/supabase/context";
import { warmLobbyPage1CacheIfStale } from "@/lib/data/supabase/rooms";
import { isSupabaseConfigured } from "@/lib/env";
import { getRedisClient } from "@/lib/redis/client";
import { noStoreJson } from "@/lib/security/http";
import { runInBackground } from "@/lib/server/background";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type DependencyStatus = "ok" | "unconfigured" | "degraded" | "error";

export async function GET() {
  const startedAt = Date.now();

  const [supabaseStatus, redisStatus] = await Promise.all([
    (async (): Promise<DependencyStatus> => {
      if (!isSupabaseConfigured()) return "unconfigured";
      try {
        const supabase = await createSupabaseServerClient();
        let { error } = await supabase.rpc("rpc_list_lobby_groups", {
          p_show_expired: true,
          p_limit: 1,
        });
        if (error && isMissingDbObjectError(error, "rpc_list_lobby_groups")) {
          const fallback = await supabase.from("groups").select("id").limit(1);
          error = fallback.error;
        }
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

  if (supabaseStatus === "ok" && redisStatus === "ok") {
    const repoCtx = new SupabaseRepoContext();
    runInBackground(() => warmLobbyPage1CacheIfStale(repoCtx));
  }

  const healthy = supabaseStatus !== "error";
  return noStoreJson(
    {
      ok: healthy,
      status: healthy ? "ok" : "unhealthy",
      checks: {
        app: "ok",
        database: supabaseStatus,
        cache: redisStatus,
      },
      latencyMs: Math.max(0, Date.now() - startedAt),
      timestamp: new Date().toISOString(),
    },
    { status: healthy ? 200 : 503 },
  );
}


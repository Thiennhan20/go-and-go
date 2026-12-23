import { z } from "zod";
import { handleApiError } from "@/lib/data";
import {
  invalidateActiveSeasonalCache,
  invalidateAllAppCaches,
  invalidateAppSettingsCache,
  invalidateLobbyCache,
  invalidatePublicFeedCache,
} from "@/lib/redis/app-cache";
import { recordAdminAuditLog, requireAdminApi } from "@/lib/security/admin-auth";
import { noStoreJson } from "@/lib/security/http";

const cacheSchema = z.object({
  scope: z.enum(["lobby", "feed", "seasonal", "settings", "all"]),
});

export async function POST(req: Request) {
  try {
    const admin = await requireAdminApi(req, {
      rateLimitBucket: "system-cache",
      maxHits: 30,
      windowMs: 5 * 60_000,
    });
    const { scope } = cacheSchema.parse(await req.json());

    switch (scope) {
      case "lobby":
        await invalidateLobbyCache();
        break;
      case "feed":
        await invalidatePublicFeedCache();
        break;
      case "seasonal":
        await invalidateActiveSeasonalCache();
        break;
      case "settings":
        await invalidateAppSettingsCache();
        break;
      case "all":
        await invalidateAllAppCaches();
        break;
    }

    await recordAdminAuditLog(admin.adminClient, {
      actorUserId: admin.userId,
      actorEmail: admin.email,
      action: "system.cache.clear",
      targetType: "redis_cache",
      targetId: scope,
      metadata: { scope },
      req,
    });

    return noStoreJson({ ok: true, scope });
  } catch (err) {
    return handleApiError(err);
  }
}


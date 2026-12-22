import { handleApiError } from "@/lib/data";
import { runScheduledSeasonalPreparation } from "@/lib/data/seasonal";
import { requireAdminApi } from "@/lib/security/admin-auth";
import { noStoreJson } from "@/lib/security/http";

export async function POST(req: Request) {
  try {
    const admin = await requireAdminApi(req, {
      rateLimitBucket: "seasonal-prepare-now",
      maxHits: 6,
      windowMs: 60 * 60_000,
    });
    const result = await runScheduledSeasonalPreparation({ actor: admin, req });
    return noStoreJson({ ok: true, ...result });
  } catch (err) {
    return handleApiError(err);
  }
}


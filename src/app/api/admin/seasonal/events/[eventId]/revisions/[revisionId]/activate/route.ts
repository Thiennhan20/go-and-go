import { handleApiError } from "@/lib/data";
import { activateSeasonalRevision } from "@/lib/data/seasonal";
import { requireAdminApi } from "@/lib/security/admin-auth";
import { noStoreJson } from "@/lib/security/http";

export async function POST(
  req: Request,
  context: { params: Promise<{ eventId: string; revisionId: string }> },
) {
  try {
    const admin = await requireAdminApi(req, {
      rateLimitBucket: "seasonal-activate",
      maxHits: 40,
      windowMs: 10 * 60_000,
    });
    const { eventId, revisionId } = await context.params;
    const detail = await activateSeasonalRevision(
      admin.adminClient,
      admin,
      eventId,
      revisionId,
      req,
    );
    return noStoreJson({ detail });
  } catch (err) {
    return handleApiError(err);
  }
}


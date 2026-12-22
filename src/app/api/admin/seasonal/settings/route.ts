import { z } from "zod";
import { handleApiError } from "@/lib/data";
import { updateSeasonalSettings } from "@/lib/data/seasonal";
import { requireAdminApi } from "@/lib/security/admin-auth";
import { noStoreJson } from "@/lib/security/http";

const settingsSchema = z.object({
  globalEnabled: z.boolean().optional(),
  pinnedEventId: z.string().uuid().nullable().optional(),
});

export async function PATCH(req: Request) {
  try {
    const admin = await requireAdminApi(req, {
      rateLimitBucket: "seasonal-settings",
      maxHits: 30,
      windowMs: 5 * 60_000,
    });
    const body = settingsSchema.parse(await req.json());
    const settings = await updateSeasonalSettings(admin.adminClient, admin, body, req);
    return noStoreJson({ settings });
  } catch (err) {
    return handleApiError(err);
  }
}


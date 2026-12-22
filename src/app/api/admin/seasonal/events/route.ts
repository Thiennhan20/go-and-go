import { z } from "zod";
import { handleApiError } from "@/lib/data";
import { createSeasonalEvent } from "@/lib/data/seasonal";
import { requireAdminApi } from "@/lib/security/admin-auth";
import { noStoreJson } from "@/lib/security/http";

const createEventSchema = z.object({
  name: z.string().trim().min(2, "Vui lòng nhập tên dịp lễ.").max(80),
  occasionHint: z.string().trim().max(320).optional(),
  startsAt: z.string().min(1),
  endsAt: z.string().min(1),
  leadDays: z.number().int().min(0).max(30).optional(),
  isEnabled: z.boolean().optional(),
  autoGenerate: z.boolean().optional(),
  generateBanner: z.boolean().optional(),
});

export async function POST(req: Request) {
  try {
    const admin = await requireAdminApi(req, {
      rateLimitBucket: "seasonal-event-create",
      maxHits: 20,
      windowMs: 10 * 60_000,
    });
    const body = createEventSchema.parse(await req.json());
    const event = await createSeasonalEvent(admin.adminClient, admin, body, req);
    return noStoreJson({ event }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}


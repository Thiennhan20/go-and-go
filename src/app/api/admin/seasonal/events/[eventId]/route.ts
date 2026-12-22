import { z } from "zod";
import { handleApiError } from "@/lib/data";
import {
  deleteSeasonalEvent,
  getActiveSeasonalSelection,
  getAdminEventDetail,
  updateSeasonalEvent,
} from "@/lib/data/seasonal";
import { requireAdminApi } from "@/lib/security/admin-auth";
import { noStoreJson } from "@/lib/security/http";

const updateEventSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  occasionHint: z.string().trim().max(320).optional(),
  startsAt: z.string().min(1).optional(),
  endsAt: z.string().min(1).optional(),
  leadDays: z.number().int().min(0).max(30).optional(),
  isEnabled: z.boolean().optional(),
  autoGenerate: z.boolean().optional(),
  generateBanner: z.boolean().optional(),
});

export async function GET(
  _req: Request,
  context: { params: Promise<{ eventId: string }> },
) {
  try {
    const admin = await requireAdminApi();
    const { eventId } = await context.params;
    const { activeEventId, pinnedEventId } = await getActiveSeasonalSelection(admin.adminClient);

    const detail = await getAdminEventDetail(
      admin.adminClient,
      eventId,
      activeEventId,
      pinnedEventId,
    );
    return noStoreJson(detail);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ eventId: string }> },
) {
  try {
    const admin = await requireAdminApi(req, {
      rateLimitBucket: "seasonal-event-update",
      maxHits: 40,
      windowMs: 5 * 60_000,
    });
    const { eventId } = await context.params;
    const body = updateEventSchema.parse(await req.json());
    const event = await updateSeasonalEvent(admin.adminClient, admin, eventId, body, req);
    return noStoreJson({ event });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ eventId: string }> },
) {
  try {
    const admin = await requireAdminApi(req, {
      rateLimitBucket: "seasonal-event-delete",
      maxHits: 20,
      windowMs: 10 * 60_000,
    });
    const { eventId } = await context.params;
    const result = await deleteSeasonalEvent(admin.adminClient, admin, eventId, req);
    return noStoreJson({ ok: true, ...result });
  } catch (err) {
    return handleApiError(err);
  }
}


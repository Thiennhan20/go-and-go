import { z } from "zod";
import { handleApiError } from "@/lib/data";
import { bulkDeleteAdminRooms, purgeExpiredAdminRooms } from "@/lib/data/admin";
import { requireAdminApi } from "@/lib/security/admin-auth";
import { noStoreJson } from "@/lib/security/http";

const bulkSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("bulk_delete"),
    groupIds: z.array(z.string().uuid()).min(1).max(50),
  }),
  z.object({
    action: z.literal("purge_expired"),
    olderThanDays: z.number().int().min(1).max(365),
  }),
]);

export async function POST(req: Request) {
  try {
    const parsed = bulkSchema.parse(await req.json());
    if (parsed.action === "purge_expired") {
      const admin = await requireAdminApi(req, {
        requireSuperAdmin: true,
        rateLimitBucket: "room-purge",
        maxHits: 10,
        windowMs: 10 * 60_000,
      });
      const result = await purgeExpiredAdminRooms(
        admin.adminClient,
        admin,
        parsed.olderThanDays,
        req,
      );
      return noStoreJson({ ok: true, ...result });
    }

    const admin = await requireAdminApi(req, {
      rateLimitBucket: "room-bulk-delete",
      maxHits: 20,
      windowMs: 5 * 60_000,
    });
    const result = await bulkDeleteAdminRooms(admin.adminClient, admin, parsed.groupIds, req);
    return noStoreJson({ ok: true, ...result });
  } catch (err) {
    return handleApiError(err);
  }
}


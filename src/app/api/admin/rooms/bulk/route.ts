import { z } from "zod";
import { handleApiError } from "@/lib/data";
import {
  bulkHardDeleteAdminRooms,
  bulkRestoreAdminRooms,
  bulkSoftDeleteAdminRooms,
  purgeTrashedAdminRooms,
} from "@/lib/data/admin";
import { requireAdminApi } from "@/lib/security/admin-auth";
import { noStoreJson } from "@/lib/security/http";

const bulkSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("bulk_delete"),
    groupIds: z.array(z.string().uuid()).min(1).max(50),
  }),
  z.object({
    action: z.literal("bulk_restore"),
    groupIds: z.array(z.string().uuid()).min(1).max(50),
  }),
  z.object({
    action: z.literal("bulk_hard_delete"),
    groupIds: z.array(z.string().uuid()).min(1).max(50),
  }),
  z.object({
    action: z.literal("purge_trash"),
    olderThanDays: z.number().int().min(0).max(365),
  }),
]);

export async function POST(req: Request) {
  try {
    const parsed = bulkSchema.parse(await req.json());

    if (parsed.action === "purge_trash") {
      const admin = await requireAdminApi(req, {
        requireSuperAdmin: true,
        rateLimitBucket: "room-purge-trash",
        maxHits: 10,
        windowMs: 10 * 60_000,
      });
      const result = await purgeTrashedAdminRooms(
        admin.adminClient,
        admin,
        parsed.olderThanDays,
        req,
      );
      return noStoreJson({ ok: true, ...result });
    }

    if (parsed.action === "bulk_hard_delete") {
      const admin = await requireAdminApi(req, {
        requireSuperAdmin: true,
        rateLimitBucket: "room-bulk-hard-delete",
        maxHits: 15,
        windowMs: 10 * 60_000,
      });
      const result = await bulkHardDeleteAdminRooms(
        admin.adminClient,
        admin,
        parsed.groupIds,
        req,
      );
      return noStoreJson({ ok: true, ...result });
    }

    if (parsed.action === "bulk_restore") {
      const admin = await requireAdminApi(req, {
        rateLimitBucket: "room-bulk-restore",
        maxHits: 30,
        windowMs: 5 * 60_000,
      });
      const result = await bulkRestoreAdminRooms(
        admin.adminClient,
        admin,
        parsed.groupIds,
        req,
      );
      return noStoreJson({ ok: true, ...result });
    }

    const admin = await requireAdminApi(req, {
      rateLimitBucket: "room-bulk-delete",
      maxHits: 30,
      windowMs: 5 * 60_000,
    });
    const result = await bulkSoftDeleteAdminRooms(admin.adminClient, admin, parsed.groupIds, req);
    return noStoreJson({ ok: true, ...result });
  } catch (err) {
    return handleApiError(err);
  }
}

import { z } from "zod";
import { handleApiError } from "@/lib/data";
import {
  getAdminRoomDetail,
  hardDeleteAdminRoom,
  softDeleteAdminRoom,
  updateAdminRoom,
} from "@/lib/data/admin";
import { requireAdminApi } from "@/lib/security/admin-auth";
import { noStoreJson } from "@/lib/security/http";
import {
  ROOM_PASSWORD_MAX_LENGTH,
  ROOM_PASSWORD_MIN_LENGTH,
} from "@/lib/security/room-password";

const patchRoomSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  visibility: z.enum(["public", "private"]).optional(),
  meetingLabel: z.string().trim().max(160).nullable().optional(),
  meetingLat: z.number().min(-90).max(90).nullable().optional(),
  meetingLng: z.number().min(-180).max(180).nullable().optional(),
  expiresAt: z.string().optional(),
  extendHours: z.number().int().min(1).max(720).optional(),
  closeNow: z.boolean().optional(),
  reopenHours: z.number().int().min(1).max(720).optional(),
  roomPassword: z
    .string()
    .trim()
    .min(ROOM_PASSWORD_MIN_LENGTH)
    .max(ROOM_PASSWORD_MAX_LENGTH)
    .optional(),
  removePassword: z.boolean().optional(),
  removeCover: z.boolean().optional(),
});

const deleteRoomBodySchema = z.object({
  permanent: z.boolean().optional(),
});

export async function GET(
  _req: Request,
  context: { params: Promise<{ groupId: string }> },
) {
  try {
    const admin = await requireAdminApi();
    const { groupId } = await context.params;
    const detail = await getAdminRoomDetail(admin.adminClient, groupId);
    return noStoreJson(detail);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ groupId: string }> },
) {
  try {
    const admin = await requireAdminApi(req, {
      rateLimitBucket: "room-update",
      maxHits: 60,
      windowMs: 5 * 60_000,
    });
    const { groupId } = await context.params;
    const patch = patchRoomSchema.parse(await req.json());
    const detail = await updateAdminRoom(admin.adminClient, admin, groupId, patch, req);
    return noStoreJson(detail);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ groupId: string }> },
) {
  try {
    const { searchParams } = new URL(req.url);
    const body = deleteRoomBodySchema.parse(await req.json().catch(() => ({})));
    const permanent = searchParams.get("permanent") === "true" || body.permanent === true;
    const { groupId } = await context.params;

    if (permanent) {
      const admin = await requireAdminApi(req, {
        requireSuperAdmin: true,
        rateLimitBucket: "room-hard-delete",
        maxHits: 20,
        windowMs: 10 * 60_000,
      });
      const result = await hardDeleteAdminRoom(admin.adminClient, admin, groupId, req);
      return noStoreJson({ ok: true, permanent: true, ...result });
    }

    const admin = await requireAdminApi(req, {
      rateLimitBucket: "room-delete",
      maxHits: 30,
      windowMs: 5 * 60_000,
    });
    const result = await softDeleteAdminRoom(admin.adminClient, admin, groupId, req);
    return noStoreJson({ ok: true, permanent: false, ...result });
  } catch (err) {
    return handleApiError(err);
  }
}

import { z } from "zod";
import { handleApiError } from "@/lib/data";
import {
  createAdminRoomInvite,
  removeAdminRoomMember,
  restoreAdminRoom,
  revokeAdminRoomInvites,
  transferAdminRoomOwner,
} from "@/lib/data/admin";
import { requireAdminApi } from "@/lib/security/admin-auth";
import { noStoreJson } from "@/lib/security/http";

const roomActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("remove_member"),
    userId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("transfer_owner"),
    userId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("create_invite"),
  }),
  z.object({
    action: z.literal("revoke_invites"),
  }),
  z.object({
    action: z.literal("restore_room"),
  }),
]);

export async function POST(
  req: Request,
  context: { params: Promise<{ groupId: string }> },
) {
  try {
    const admin = await requireAdminApi(req, {
      rateLimitBucket: "room-action",
      maxHits: 60,
      windowMs: 5 * 60_000,
    });
    const { groupId } = await context.params;
    const body = roomActionSchema.parse(await req.json());

    let detail;
    switch (body.action) {
      case "remove_member":
        detail = await removeAdminRoomMember(admin.adminClient, admin, groupId, body.userId, req);
        break;
      case "transfer_owner":
        detail = await transferAdminRoomOwner(admin.adminClient, admin, groupId, body.userId, req);
        break;
      case "create_invite":
        detail = await createAdminRoomInvite(admin.adminClient, admin, groupId, req);
        break;
      case "revoke_invites":
        detail = await revokeAdminRoomInvites(admin.adminClient, admin, groupId, req);
        break;
      case "restore_room":
        detail = await restoreAdminRoom(admin.adminClient, admin, groupId, req);
        break;
    }

    return noStoreJson(detail);
  } catch (err) {
    return handleApiError(err);
  }
}

import { handleApiError } from "@/lib/data";
import { deleteAdminRoom } from "@/lib/data/admin";
import { requireAdminApi } from "@/lib/security/admin-auth";
import { noStoreJson } from "@/lib/security/http";

export async function DELETE(
  req: Request,
  context: { params: Promise<{ groupId: string }> },
) {
  try {
    const admin = await requireAdminApi(req, {
      rateLimitBucket: "room-delete",
      maxHits: 30,
      windowMs: 5 * 60_000,
    });
    const { groupId } = await context.params;
    const result = await deleteAdminRoom(admin.adminClient, admin, groupId, req);
    return noStoreJson({ ok: true, ...result });
  } catch (err) {
    return handleApiError(err);
  }
}


import { z } from "zod";
import { handleApiError } from "@/lib/data";
import { deleteAdminComments, listAdminComments } from "@/lib/data/admin";
import { clampPageLimit } from "@/lib/domain/pagination";
import { requireAdminApi } from "@/lib/security/admin-auth";
import { noStoreJson } from "@/lib/security/http";

const deleteSchema = z.object({
  commentIds: z.array(z.string().uuid()).min(1).max(80),
});

export async function GET(req: Request) {
  try {
    const admin = await requireAdminApi();
    const { searchParams } = new URL(req.url);
    const page = await listAdminComments(admin.adminClient, {
      q: searchParams.get("q"),
      groupId: searchParams.get("groupId"),
      userId: searchParams.get("userId"),
      cursor: searchParams.get("cursor"),
      limit: clampPageLimit(searchParams.get("limit"), 30, 60),
    });
    return noStoreJson(page);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    const admin = await requireAdminApi(req, {
      rateLimitBucket: "comment-delete",
      maxHits: 50,
      windowMs: 5 * 60_000,
    });
    const body = deleteSchema.parse(await req.json());
    const result = await deleteAdminComments(admin.adminClient, admin, body.commentIds, req);
    return noStoreJson({ ok: true, ...result });
  } catch (err) {
    return handleApiError(err);
  }
}


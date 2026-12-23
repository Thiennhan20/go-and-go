import { z } from "zod";
import { handleApiError } from "@/lib/data";
import { deleteAdminPhotos, listAdminPhotos } from "@/lib/data/admin";
import { clampPageLimit } from "@/lib/domain/pagination";
import { requireAdminApi } from "@/lib/security/admin-auth";
import { noStoreJson } from "@/lib/security/http";

const deleteSchema = z.object({
  photoIds: z.array(z.string().uuid()).min(1).max(60),
});

export async function GET(req: Request) {
  try {
    const admin = await requireAdminApi();
    const { searchParams } = new URL(req.url);
    const page = await listAdminPhotos(admin.adminClient, {
      q: searchParams.get("q"),
      groupId: searchParams.get("groupId"),
      userId: searchParams.get("userId"),
      cursor: searchParams.get("cursor"),
      limit: clampPageLimit(searchParams.get("limit"), 24, 48),
    });
    return noStoreJson(page);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    const admin = await requireAdminApi(req, {
      rateLimitBucket: "photo-delete",
      maxHits: 40,
      windowMs: 5 * 60_000,
    });
    const body = deleteSchema.parse(await req.json());
    const result = await deleteAdminPhotos(admin.adminClient, admin, body.photoIds, req);
    return noStoreJson({ ok: true, ...result });
  } catch (err) {
    return handleApiError(err);
  }
}


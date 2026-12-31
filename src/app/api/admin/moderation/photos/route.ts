import { z } from "zod";
import { handleApiError } from "@/lib/data";
import {
  type AdminModerationStatusFilter,
  hardDeleteAdminPhotos,
  listAdminPhotos,
  restoreAdminPhotos,
  softDeleteAdminPhotos,
} from "@/lib/data/admin";
import { clampPageLimit } from "@/lib/domain/pagination";
import { requireAdminApi } from "@/lib/security/admin-auth";
import { noStoreJson } from "@/lib/security/http";

const deleteSchema = z.object({
  photoIds: z.array(z.string().uuid()).min(1).max(60),
  permanent: z.boolean().optional(),
});

const restoreSchema = z.object({
  action: z.literal("restore"),
  photoIds: z.array(z.string().uuid()).min(1).max(60),
});

export async function GET(req: Request) {
  try {
    const admin = await requireAdminApi();
    const { searchParams } = new URL(req.url);
    const statusParam = searchParams.get("status");
    const status: AdminModerationStatusFilter =
      statusParam === "deleted" || statusParam === "all" ? statusParam : "active";

    const mediaParam = searchParams.get("mediaType");
    const mediaType = mediaParam === "image" || mediaParam === "video" ? mediaParam : "all";

    const page = await listAdminPhotos(admin.adminClient, {
      q: searchParams.get("q"),
      groupId: searchParams.get("groupId"),
      userId: searchParams.get("userId"),
      status,
      mediaType,
      cursor: searchParams.get("cursor"),
      limit: clampPageLimit(searchParams.get("limit"), 24, 48),
    });
    return noStoreJson(page);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const admin = await requireAdminApi(req, {
      rateLimitBucket: "photo-restore",
      maxHits: 40,
      windowMs: 5 * 60_000,
    });
    const body = restoreSchema.parse(await req.json());
    const result = await restoreAdminPhotos(admin.adminClient, admin, body.photoIds, req);
    return noStoreJson({ ok: true, ...result });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    const body = deleteSchema.parse(await req.json());
    if (body.permanent) {
      const admin = await requireAdminApi(req, {
        requireSuperAdmin: true,
        rateLimitBucket: "photo-hard-delete",
        maxHits: 30,
        windowMs: 10 * 60_000,
      });
      const result = await hardDeleteAdminPhotos(admin.adminClient, admin, body.photoIds, req);
      return noStoreJson({ ok: true, permanent: true, ...result });
    }

    const admin = await requireAdminApi(req, {
      rateLimitBucket: "photo-delete",
      maxHits: 40,
      windowMs: 5 * 60_000,
    });
    const result = await softDeleteAdminPhotos(admin.adminClient, admin, body.photoIds, req);
    return noStoreJson({ ok: true, permanent: false, ...result });
  } catch (err) {
    return handleApiError(err);
  }
}

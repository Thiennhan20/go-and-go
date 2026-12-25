import { z } from "zod";
import { handleApiError } from "@/lib/data";
import {
  type AdminModerationStatusFilter,
  hardDeleteAdminComments,
  listAdminComments,
  restoreAdminComments,
  softDeleteAdminComments,
} from "@/lib/data/admin";
import { clampPageLimit } from "@/lib/domain/pagination";
import { requireAdminApi } from "@/lib/security/admin-auth";
import { noStoreJson } from "@/lib/security/http";

const deleteSchema = z.object({
  commentIds: z.array(z.string().uuid()).min(1).max(80),
  permanent: z.boolean().optional(),
});

const restoreSchema = z.object({
  action: z.literal("restore"),
  commentIds: z.array(z.string().uuid()).min(1).max(80),
});

export async function GET(req: Request) {
  try {
    const admin = await requireAdminApi();
    const { searchParams } = new URL(req.url);
    const statusParam = searchParams.get("status");
    const status: AdminModerationStatusFilter =
      statusParam === "deleted" || statusParam === "all" ? statusParam : "active";

    const page = await listAdminComments(admin.adminClient, {
      q: searchParams.get("q"),
      groupId: searchParams.get("groupId"),
      userId: searchParams.get("userId"),
      status,
      cursor: searchParams.get("cursor"),
      limit: clampPageLimit(searchParams.get("limit"), 30, 60),
    });
    return noStoreJson(page);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const admin = await requireAdminApi(req, {
      rateLimitBucket: "comment-restore",
      maxHits: 50,
      windowMs: 5 * 60_000,
    });
    const body = restoreSchema.parse(await req.json());
    const result = await restoreAdminComments(admin.adminClient, admin, body.commentIds, req);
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
        rateLimitBucket: "comment-hard-delete",
        maxHits: 30,
        windowMs: 10 * 60_000,
      });
      const result = await hardDeleteAdminComments(admin.adminClient, admin, body.commentIds, req);
      return noStoreJson({ ok: true, permanent: true, ...result });
    }

    const admin = await requireAdminApi(req, {
      rateLimitBucket: "comment-delete",
      maxHits: 50,
      windowMs: 5 * 60_000,
    });
    const result = await softDeleteAdminComments(admin.adminClient, admin, body.commentIds, req);
    return noStoreJson({ ok: true, permanent: false, ...result });
  } catch (err) {
    return handleApiError(err);
  }
}

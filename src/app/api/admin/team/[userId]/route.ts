import { z } from "zod";
import { handleApiError } from "@/lib/data";
import { revokeAdminAccess, updateAdminTeamMember } from "@/lib/data/admin";
import { requireAdminApi } from "@/lib/security/admin-auth";
import { noStoreJson } from "@/lib/security/http";

const updateSchema = z.object({
  role: z.enum(["super_admin", "admin"]).optional(),
  note: z.string().trim().max(160).nullable().optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ userId: string }> },
) {
  try {
    const admin = await requireAdminApi(req, {
      requireSuperAdmin: true,
      rateLimitBucket: "admin-team-mutate",
      maxHits: 20,
      windowMs: 10 * 60_000,
    });
    const { userId } = await context.params;
    const body = updateSchema.parse(await req.json());
    const member = await updateAdminTeamMember(admin.adminClient, admin, userId, body, req);
    return noStoreJson({ member });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ userId: string }> },
) {
  try {
    const admin = await requireAdminApi(req, {
      requireSuperAdmin: true,
      rateLimitBucket: "admin-team-mutate",
      maxHits: 20,
      windowMs: 10 * 60_000,
    });
    const { userId } = await context.params;
    const result = await revokeAdminAccess(admin.adminClient, admin, userId, req);
    return noStoreJson({ ok: true, ...result });
  } catch (err) {
    return handleApiError(err);
  }
}


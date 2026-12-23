import { z } from "zod";
import { handleApiError } from "@/lib/data";
import { grantAdminAccess, listAdminTeam } from "@/lib/data/admin";
import { requireAdminApi } from "@/lib/security/admin-auth";
import { noStoreJson } from "@/lib/security/http";

const grantSchema = z.object({
  identifier: z.string().trim().min(3, "Vui lòng nhập email hoặc UUID.").max(254),
  role: z.enum(["super_admin", "admin"]).default("admin"),
  note: z.string().trim().max(160).nullable().optional(),
});

export async function GET() {
  try {
    const admin = await requireAdminApi();
    const team = await listAdminTeam(admin.adminClient);
    return noStoreJson({ team });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const admin = await requireAdminApi(req, {
      requireSuperAdmin: true,
      rateLimitBucket: "admin-team-mutate",
      maxHits: 20,
      windowMs: 10 * 60_000,
    });
    const body = grantSchema.parse(await req.json());
    const member = await grantAdminAccess(admin.adminClient, admin, body, req);
    return noStoreJson({ member }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}


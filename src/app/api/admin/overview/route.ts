import { handleApiError } from "@/lib/data";
import { getAdminDashboardStats } from "@/lib/data/admin";
import { requireAdminApi } from "@/lib/security/admin-auth";
import { noStoreJson } from "@/lib/security/http";

export async function GET(req: Request) {
  try {
    const admin = await requireAdminApi();
    const url = new URL(req.url);
    const bypassCache = url.searchParams.get("refresh") === "1";
    const stats = await getAdminDashboardStats(admin.adminClient, admin, { bypassCache });
    return noStoreJson({ stats });
  } catch (err) {
    return handleApiError(err);
  }
}


import { handleApiError } from "@/lib/data";
import { getAdminDashboardStats } from "@/lib/data/admin";
import { requireAdminApi } from "@/lib/security/admin-auth";
import { noStoreJson } from "@/lib/security/http";

export async function GET() {
  try {
    const admin = await requireAdminApi();
    const stats = await getAdminDashboardStats(admin.adminClient, admin);
    return noStoreJson({ stats });
  } catch (err) {
    return handleApiError(err);
  }
}


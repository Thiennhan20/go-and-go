import { handleApiError } from "@/lib/data";
import { listAdminAuditLogs } from "@/lib/data/admin";
import { clampPageLimit } from "@/lib/domain/pagination";
import { requireAdminApi } from "@/lib/security/admin-auth";
import { noStoreJson } from "@/lib/security/http";

export async function GET(req: Request) {
  try {
    const admin = await requireAdminApi();
    const { searchParams } = new URL(req.url);

    const page = await listAdminAuditLogs(admin.adminClient, {
      action: searchParams.get("action"),
      cursor: searchParams.get("cursor"),
      limit: clampPageLimit(searchParams.get("limit"), 25, 50),
    });

    return noStoreJson(page);
  } catch (err) {
    return handleApiError(err);
  }
}


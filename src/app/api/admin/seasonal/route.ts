import { handleApiError } from "@/lib/data";
import { getAdminSeasonalWorkspace } from "@/lib/data/seasonal";
import { requireAdminApi } from "@/lib/security/admin-auth";
import { noStoreJson } from "@/lib/security/http";

export async function GET(req: Request) {
  try {
    const admin = await requireAdminApi();
    const { searchParams } = new URL(req.url);
    const workspace = await getAdminSeasonalWorkspace(
      admin.adminClient,
      searchParams.get("eventId"),
    );
    return noStoreJson(workspace);
  } catch (err) {
    return handleApiError(err);
  }
}


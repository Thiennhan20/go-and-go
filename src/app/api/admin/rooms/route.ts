import { handleApiError } from "@/lib/data";
import { listAdminRooms } from "@/lib/data/admin";
import { clampPageLimit } from "@/lib/domain/pagination";
import { requireAdminApi } from "@/lib/security/admin-auth";
import { noStoreJson } from "@/lib/security/http";

export async function GET(req: Request) {
  try {
    const admin = await requireAdminApi();
    const { searchParams } = new URL(req.url);

    const visibilityParam = searchParams.get("visibility");
    const visibility =
      visibilityParam === "public" || visibilityParam === "private"
        ? visibilityParam
        : "all";

    const statusParam = searchParams.get("status");
    const status =
      statusParam === "active" || statusParam === "expired"
        ? statusParam
        : "all";

    const page = await listAdminRooms(admin.adminClient, {
      q: searchParams.get("q"),
      visibility,
      status,
      cursor: searchParams.get("cursor"),
      limit: clampPageLimit(searchParams.get("limit"), 20, 40),
    });

    return noStoreJson(page);
  } catch (err) {
    return handleApiError(err);
  }
}


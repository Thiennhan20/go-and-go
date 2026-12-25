import { handleApiError } from "@/lib/data";
import { type AdminRoomsSort, listAdminRooms } from "@/lib/data/admin";
import { clampPageLimit } from "@/lib/domain/pagination";
import { requireAdminApi } from "@/lib/security/admin-auth";
import { noStoreJson } from "@/lib/security/http";

const VALID_SORTS = new Set<AdminRoomsSort>(["newest", "expiring_soon", "members", "photos"]);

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
      statusParam === "active" || statusParam === "expired" || statusParam === "deleted"
        ? statusParam
        : "all";

    const sortParam = searchParams.get("sort") as AdminRoomsSort | null;
    const sort: AdminRoomsSort = sortParam && VALID_SORTS.has(sortParam) ? sortParam : "newest";

    const page = await listAdminRooms(admin.adminClient, {
      q: searchParams.get("q"),
      visibility,
      status,
      sort,
      cursor: searchParams.get("cursor"),
      limit: clampPageLimit(searchParams.get("limit"), 20, 40),
    });

    return noStoreJson(page);
  } catch (err) {
    return handleApiError(err);
  }
}

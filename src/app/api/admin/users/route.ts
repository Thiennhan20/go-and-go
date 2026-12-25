import { handleApiError } from "@/lib/data";
import { listAdminUsers } from "@/lib/data/admin";
import { clampPageLimit } from "@/lib/domain/pagination";
import { requireAdminApi } from "@/lib/security/admin-auth";
import { noStoreJson } from "@/lib/security/http";

export async function GET(req: Request) {
  try {
    const admin = await requireAdminApi();
    const { searchParams } = new URL(req.url);

    const providerParam = searchParams.get("provider");
    const provider =
      providerParam === "email" || providerParam === "google" ? providerParam : "all";

    const statusParam = searchParams.get("status");
    const status =
      statusParam === "active" ||
      statusParam === "banned" ||
      statusParam === "admin" ||
      statusParam === "deleted"
        ? statusParam
        : "all";

    const page = await listAdminUsers(admin.adminClient, {
      q: searchParams.get("q"),
      provider,
      status,
      cursor: searchParams.get("cursor"),
      limit: clampPageLimit(searchParams.get("limit"), 24, 50),
    });

    return noStoreJson(page);
  } catch (err) {
    return handleApiError(err);
  }
}

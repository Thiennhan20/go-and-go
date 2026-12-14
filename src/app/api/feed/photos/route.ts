import { getRepository, handleApiError } from "@/lib/data";
import { clampPageLimit } from "@/lib/domain/pagination";
import { noStoreJson } from "@/lib/security/http";

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const cursor = searchParams.get("cursor");
    const limit = clampPageLimit(searchParams.get("limit"), 12, 30);

    const repo = getRepository();
    const page = await repo.listPublicPhotoFeedPage({ cursor, limit });
    return noStoreJson({
      items: page.items,
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
    });
  } catch (err) {
    return handleApiError(err);
  }
}


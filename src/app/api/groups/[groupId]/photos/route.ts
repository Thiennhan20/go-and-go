import { getRepository, handleApiError } from "@/lib/data";
import { clampPageLimit } from "@/lib/domain/pagination";
import { noStoreJson } from "@/lib/security/http";

export async function GET(
  req: Request,
  context: { params: Promise<{ groupId: string }> },
) {
  try {
    const { groupId } = await context.params;
    const { searchParams } = new URL(req.url);
    const cursor = searchParams.get("cursor");
    const limit = clampPageLimit(searchParams.get("limit"), 12, 30);

    const repo = getRepository();
    const page = await repo.listRoomPhotosPage(groupId, { cursor, limit });
    return noStoreJson(page);
  } catch (err) {
    return handleApiError(err);
  }
}


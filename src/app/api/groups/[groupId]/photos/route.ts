import { NextResponse } from "next/server";
import { getRepository, handleApiError } from "@/lib/data";
import { clampPageLimit } from "@/lib/domain/pagination";

export async function GET(
  req: Request,
  context: { params: Promise<{ groupId: string }> },
) {
  try {
    const { groupId } = await context.params;
    const { searchParams } = new URL(req.url);
    const mode = searchParams.get("mode");
    const cursor = searchParams.get("cursor");
    const rawLimit = searchParams.get("limit");

    const repo = getRepository();
    if (mode === "flat" || cursor !== null || rawLimit !== null) {
      const limit = clampPageLimit(rawLimit, 12, 30);
      const page = await repo.listRoomPhotosPage(groupId, { cursor, limit });
      return NextResponse.json(page);
    }

    const meals = await repo.listPhotoAlbum(groupId);
    return NextResponse.json({ meals });
  } catch (err) {
    return handleApiError(err);
  }
}


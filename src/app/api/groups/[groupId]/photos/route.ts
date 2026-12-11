import { NextResponse } from "next/server";
import { getRepository, handleApiError } from "@/lib/data";

export async function GET(
  _req: Request,
  context: { params: Promise<{ groupId: string }> },
) {
  try {
    const { groupId } = await context.params;
    const repo = getRepository();
    const meals = await repo.listPhotoAlbum(groupId);
    return NextResponse.json({ meals });
  } catch (err) {
    return handleApiError(err);
  }
}


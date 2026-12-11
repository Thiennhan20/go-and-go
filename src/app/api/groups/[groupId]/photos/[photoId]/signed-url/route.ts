import { NextResponse } from "next/server";
import { getRepository, handleApiError } from "@/lib/data";

export async function GET(
  _req: Request,
  context: { params: Promise<{ groupId: string; photoId: string }> },
) {
  try {
    const { groupId, photoId } = await context.params;
    const repo = getRepository();
    const signedUrl = await repo.refreshPhotoSignedUrl(groupId, photoId);
    return NextResponse.json({ signedUrl });
  } catch (err) {
    return handleApiError(err);
  }
}


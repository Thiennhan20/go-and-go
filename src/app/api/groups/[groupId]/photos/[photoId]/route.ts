import { NextResponse } from "next/server";
import { getRepository, handleApiError } from "@/lib/data";

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ groupId: string; photoId: string }> },
) {
  try {
    const { groupId, photoId } = await context.params;
    const repo = getRepository();
    await repo.deleteLunchPhoto(groupId, photoId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}


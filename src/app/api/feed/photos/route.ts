import { NextResponse } from "next/server";
import { getRepository, handleApiError } from "@/lib/data";

export async function GET() {
  try {
    const repo = getRepository();
    const photos = await repo.listPublicPhotoFeed();
    return NextResponse.json({ photos });
  } catch (err) {
    return handleApiError(err);
  }
}


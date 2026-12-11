import { NextResponse } from "next/server";
import { getRepository, handleApiError } from "@/lib/data";

export async function GET() {
  try {
    const repo = getRepository();
    const [rooms, profile] = await Promise.all([
      repo.listLobbyRooms(),
      repo.getCurrentProfile(),
    ]);
    return NextResponse.json({ rooms, profile });
  } catch (err) {
    return handleApiError(err);
  }
}


import { NextResponse } from "next/server";
import { getRepository, handleApiError } from "@/lib/data";

export async function POST(
  _req: Request,
  context: { params: Promise<{ groupId: string; pollId: string }> },
) {
  try {
    const { groupId, pollId } = await context.params;
    const repo = getRepository();
    const visit = await repo.confirmVisit(groupId, pollId);
    return NextResponse.json({ visit }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}


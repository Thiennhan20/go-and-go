import { NextResponse } from "next/server";
import { getRepository, handleApiError } from "@/lib/data";

export async function GET(
  _req: Request,
  context: { params: Promise<{ groupId: string; pollId: string }> },
) {
  try {
    const { groupId, pollId } = await context.params;
    const repo = getRepository();
    const pollDetail = await repo.getPollDetail(groupId, pollId);
    return NextResponse.json({ pollDetail });
  } catch (err) {
    return handleApiError(err);
  }
}


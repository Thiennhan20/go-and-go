import { NextResponse } from "next/server";
import { getRepository, handleApiError } from "@/lib/data";

export async function GET(
  _req: Request,
  context: { params: Promise<{ groupId: string }> },
) {
  try {
    const { groupId } = await context.params;
    const repo = getRepository();
    const overview = await repo.getGroupOverview(groupId);
    return NextResponse.json({ history: overview.history });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(
  _req: Request,
  context: { params: Promise<{ groupId: string }> },
) {
  try {
    const { groupId } = await context.params;
    const repo = getRepository();
    const poll = await repo.openDailyPoll(groupId);
    return NextResponse.json({ poll }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}


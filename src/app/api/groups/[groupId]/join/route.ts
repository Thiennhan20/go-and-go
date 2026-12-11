import { NextResponse } from "next/server";
import { getRepository, handleApiError } from "@/lib/data";

export async function POST(
  _req: Request,
  context: { params: Promise<{ groupId: string }> },
) {
  try {
    const { groupId } = await context.params;
    const repo = getRepository();
    const result = await repo.joinPublicGroup(groupId);
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}


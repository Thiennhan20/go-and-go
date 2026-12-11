import { NextResponse } from "next/server";
import { getRepository, handleApiError } from "@/lib/data";

export async function POST(
  _req: Request,
  context: { params: Promise<{ groupId: string }> },
) {
  try {
    const { groupId } = await context.params;
    const repo = getRepository();
    const invite = await repo.createOrRotateInvite(groupId);
    return NextResponse.json({ invite }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ groupId: string }> },
) {
  try {
    const { groupId } = await context.params;
    const repo = getRepository();
    await repo.revokeActiveInvite(groupId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}


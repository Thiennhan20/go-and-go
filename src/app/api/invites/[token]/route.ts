import { NextResponse } from "next/server";
import { getRepository, handleApiError } from "@/lib/data";

export async function GET(
  _req: Request,
  context: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await context.params;
    const repo = getRepository();
    const preview = await repo.previewInvite(token);
    return NextResponse.json(preview);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(
  _req: Request,
  context: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await context.params;
    const repo = getRepository();
    const result = await repo.joinGroupByInvite(token);
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}


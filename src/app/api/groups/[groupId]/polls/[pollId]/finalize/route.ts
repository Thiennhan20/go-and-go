import { NextResponse } from "next/server";
import { z } from "zod";
import { getRepository, handleApiError } from "@/lib/data";

const finalizeSchema = z.object({
  manualNominationId: z.string().min(1).nullable().optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ groupId: string; pollId: string }> },
) {
  try {
    const { groupId, pollId } = await context.params;
    const body = await req.json().catch(() => ({}));
    const { manualNominationId } = finalizeSchema.parse(body);
    const repo = getRepository();
    const pollDetail = await repo.finalizePoll(groupId, pollId, manualNominationId ?? null);
    return NextResponse.json({ pollDetail });
  } catch (err) {
    return handleApiError(err);
  }
}


import { NextResponse } from "next/server";
import { z } from "zod";
import { getRepository, handleApiError } from "@/lib/data";

const voteSchema = z.object({
  nominationId: z.string().min(1),
  selected: z.boolean(),
});

export async function PUT(
  req: Request,
  context: { params: Promise<{ groupId: string; pollId: string }> },
) {
  try {
    const { groupId, pollId } = await context.params;
    const body = await req.json();
    const { nominationId, selected } = voteSchema.parse(body);
    const repo = getRepository();
    const pollDetail = await repo.setVote(groupId, pollId, nominationId, selected);
    return NextResponse.json({ pollDetail });
  } catch (err) {
    return handleApiError(err);
  }
}


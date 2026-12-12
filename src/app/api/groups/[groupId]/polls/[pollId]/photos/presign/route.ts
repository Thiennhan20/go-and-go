import { NextResponse } from "next/server";
import { z } from "zod";
import { getRepository, handleApiError } from "@/lib/data";

const presignSchema = z.object({
  sizeBytes: z.number().int().positive().max(5 * 1024 * 1024),
  thumbSizeBytes: z.number().int().positive().max(1024 * 1024).nullable().optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ groupId: string; pollId: string }> },
) {
  try {
    const { groupId, pollId } = await context.params;
    const body = await req.json();
    const input = presignSchema.parse(body);
    const repo = getRepository();
    const ticket = await repo.createDirectPhotoUploadTicket(groupId, pollId, input);
    return NextResponse.json(ticket);
  } catch (err) {
    return handleApiError(err);
  }
}


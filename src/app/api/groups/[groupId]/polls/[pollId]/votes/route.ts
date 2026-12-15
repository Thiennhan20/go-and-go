import { NextResponse } from "next/server";
import { z } from "zod";
import { getRepository, handleApiError } from "@/lib/data";
import { checkSlidingRateLimit } from "@/lib/domain/rate-limit";
import { getClientIp } from "@/lib/security/http";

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
    const ip = getClientIp(req);
    const limit = await checkSlidingRateLimit(`poll:vote:${ip}:${groupId}`, 60, 60_000);
    if (!limit.allowed) {
      return NextResponse.json(
        {
          error: {
            code: "RATE_LIMITED",
            message: `Bạn bình chọn hơi nhanh. Vui lòng đợi ${limit.retryAfterSeconds} giây rồi thử lại.`,
          },
        },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
      );
    }

    const body = await req.json();
    const { nominationId, selected } = voteSchema.parse(body);
    const repo = getRepository();
    const pollDetail = await repo.setVote(groupId, pollId, nominationId, selected);
    return NextResponse.json({ pollDetail });
  } catch (err) {
    return handleApiError(err);
  }
}


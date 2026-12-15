import { NextResponse } from "next/server";
import { z } from "zod";
import { getRepository, handleApiError } from "@/lib/data";
import { checkSlidingRateLimit } from "@/lib/domain/rate-limit";
import { getClientIp } from "@/lib/security/http";

const nominateSchema = z.object({
  source: z.enum(["google", "manual"]),
  googlePlaceId: z.string().trim().min(1).nullable().optional(),
  manualName: z.string().trim().min(1).max(120).nullable().optional(),
  manualAddress: z.string().trim().max(200).nullable().optional(),
  category: z.enum(["restaurant", "cafe", "takeaway", "convenience", "other"]).default("restaurant"),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ groupId: string; pollId: string }> },
) {
  try {
    const { groupId, pollId } = await context.params;
    const ip = getClientIp(req);
    const limit = await checkSlidingRateLimit(`poll:nominate:${ip}:${groupId}`, 20, 5 * 60_000);
    if (!limit.allowed) {
      return NextResponse.json(
        {
          error: {
            code: "RATE_LIMITED",
            message: `Bạn đề xuất địa điểm hơi nhanh. Vui lòng đợi ${limit.retryAfterSeconds} giây rồi thử lại.`,
          },
        },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
      );
    }

    const body = await req.json();
    const input = nominateSchema.parse(body);
    const repo = getRepository();
    const pollDetail = await repo.nominatePlace(groupId, pollId, input);
    return NextResponse.json({ pollDetail }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}


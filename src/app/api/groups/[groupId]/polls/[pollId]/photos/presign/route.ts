import { NextResponse } from "next/server";
import { z } from "zod";
import { getRepository, handleApiError } from "@/lib/data";
import { assertPhotoUploadsAllowed } from "@/lib/data/app-settings";
import { getVerifiedAdminSession } from "@/lib/security/admin-auth";
import { checkSlidingRateLimit } from "@/lib/domain/rate-limit";
import { getClientIp } from "@/lib/security/http";

const presignSchema = z.object({
  sizeBytes: z.number().int().positive().max(5 * 1024 * 1024),
  thumbSizeBytes: z.number().int().positive().max(1024 * 1024).nullable().optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ groupId: string; pollId: string }> },
) {
  try {
    const adminSession = await getVerifiedAdminSession();
    await assertPhotoUploadsAllowed(Boolean(adminSession));

    const { groupId, pollId } = await context.params;
    const ip = getClientIp(req);
    const limit = await checkSlidingRateLimit(`photo:presign:${ip}:${groupId}`, 30, 5 * 60_000);
    if (!limit.allowed) {
      return NextResponse.json(
        {
          error: {
            code: "RATE_LIMITED",
            message: `Bạn tải ảnh lên hơi nhanh. Vui lòng đợi ${limit.retryAfterSeconds} giây rồi thử lại.`,
          },
        },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
      );
    }

    const body = await req.json();
    const input = presignSchema.parse(body);
    const repo = getRepository();
    const ticket = await repo.createDirectPhotoUploadTicket(groupId, pollId, input);
    return NextResponse.json(ticket);
  } catch (err) {
    return handleApiError(err);
  }
}


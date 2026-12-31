import { z } from "zod";
import { getRepository, handleApiError } from "@/lib/data";
import { checkSlidingRateLimit } from "@/lib/domain/rate-limit";
import { getClientIp, noStoreJson } from "@/lib/security/http";

const pinSchema = z.object({
  pinned: z.boolean(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ groupId: string }> },
) {
  try {
    const { groupId } = await context.params;
    const ip = getClientIp(req);
    const limit = await checkSlidingRateLimit(`room:pin:${ip}:${groupId}`, 30, 5 * 60_000);
    if (!limit.allowed) {
      return noStoreJson(
        {
          error: {
            code: "RATE_LIMITED",
            message: `Bạn thao tác hơi nhanh. Vui lòng đợi ${limit.retryAfterSeconds} giây rồi thử lại.`,
          },
        },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
      );
    }

    const body = pinSchema.parse(await req.json());
    const repo = getRepository();
    const result = await repo.togglePinGroup(groupId, body.pinned);
    return noStoreJson({ ok: true, ...result });
  } catch (err) {
    return handleApiError(err);
  }
}


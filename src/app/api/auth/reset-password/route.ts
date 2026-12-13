import { z } from "zod";
import { getRepository, handleApiError } from "@/lib/data";
import { checkSlidingRateLimit } from "@/lib/domain/rate-limit";
import { friendlyPasswordSchema, getClientIp, noStoreJson } from "@/lib/security/http";

const resetSchema = z.object({
  password: friendlyPasswordSchema,
});

export async function POST(req: Request) {
  try {
    const ip = getClientIp(req);
    const ipLimit = await checkSlidingRateLimit(`auth:reset:ip:${ip}`, 10, 15 * 60_000);
    if (!ipLimit.allowed) {
      return noStoreJson(
        {
          error: {
            code: "RATE_LIMITED",
            message: `Vui lòng đợi ${ipLimit.retryAfterSeconds} giây rồi thử lại.`,
          },
        },
        { status: 429, headers: { "Retry-After": String(ipLimit.retryAfterSeconds) } },
      );
    }

    const body = await req.json();
    const { password } = resetSchema.parse(body);
    const repo = getRepository();
    const result = await repo.updatePassword(password);
    return noStoreJson(result);
  } catch (err) {
    return handleApiError(err);
  }
}


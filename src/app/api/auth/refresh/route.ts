import { getRepository, handleApiError } from "@/lib/data";
import { checkSlidingRateLimit } from "@/lib/domain/rate-limit";
import { getClientIp, noStoreJson } from "@/lib/security/http";

export async function POST(req: Request) {
  try {
    const ip = getClientIp(req);
    const ipLimit = await checkSlidingRateLimit(`auth:refresh:ip:${ip}`, 30, 15 * 60_000);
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

    const repo = getRepository();
    const result = await repo.refreshSession();
    return noStoreJson(result);
  } catch (err) {
    return handleApiError(err);
  }
}


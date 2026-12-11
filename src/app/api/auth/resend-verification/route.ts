import { z } from "zod";
import { getRepository, handleApiError } from "@/lib/data";
import { checkSlidingRateLimit } from "@/lib/domain/rate-limit";
import { getClientIp, noStoreJson } from "@/lib/security/http";

const resendSchema = z.object({
  email: z.string().trim().email("Vui lòng nhập email hợp lệ.").max(254),
  next: z.string().max(500).optional(),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { email, next } = resendSchema.parse(body);

    const ip = getClientIp(req);
    const normalizedEmail = email.toLowerCase();
    const ipLimit = checkSlidingRateLimit(`auth:resend:ip:${ip}`, 5, 15 * 60_000);
    const emailLimit = checkSlidingRateLimit(`auth:resend:email:${normalizedEmail}`, 3, 15 * 60_000);

    if (!ipLimit.allowed || !emailLimit.allowed) {
      const retryAfter = Math.max(ipLimit.retryAfterSeconds, emailLimit.retryAfterSeconds);
      return noStoreJson(
        {
          error: {
            code: "RATE_LIMITED",
            message: `Bạn gửi lại email hơi nhanh. Vui lòng đợi ${retryAfter} giây.`,
          },
        },
        { status: 429, headers: { "Retry-After": String(retryAfter) } },
      );
    }

    const repo = getRepository();
    const result = await repo.resendVerificationEmail(normalizedEmail, next);
    return noStoreJson(result);
  } catch (err) {
    return handleApiError(err);
  }
}


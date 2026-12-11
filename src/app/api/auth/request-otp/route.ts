import { z } from "zod";
import { getRepository, handleApiError } from "@/lib/data";
import { checkSlidingRateLimit } from "@/lib/domain/rate-limit";
import { getClientIp, noStoreJson } from "@/lib/security/http";

const requestOtpSchema = z.object({
  email: z.string().trim().email("Vui lòng nhập email hợp lệ.").max(254),
  next: z.string().max(500).optional(),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { email, next } = requestOtpSchema.parse(body);

    const ip = getClientIp(req);
    const normalizedEmail = email.toLowerCase();
    const ipLimit = checkSlidingRateLimit(`auth:otp:ip:${ip}`, 5, 15 * 60_000);
    const emailLimit = checkSlidingRateLimit(`auth:otp:email:${normalizedEmail}`, 3, 15 * 60_000);

    if (!ipLimit.allowed || !emailLimit.allowed) {
      const retryAfter = Math.max(ipLimit.retryAfterSeconds, emailLimit.retryAfterSeconds);
      return noStoreJson(
        {
          error: {
            code: "RATE_LIMITED",
            message: `Bạn gửi yêu cầu hơi nhanh. Vui lòng đợi ${retryAfter} giây rồi thử lại.`,
          },
        },
        { status: 429, headers: { "Retry-After": String(retryAfter) } },
      );
    }

    const repo = getRepository();
    const result = await repo.requestOtp(normalizedEmail, next);
    return noStoreJson(result);
  } catch (err) {
    return handleApiError(err);
  }
}

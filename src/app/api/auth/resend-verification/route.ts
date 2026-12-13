import { z } from "zod";
import { getRepository, handleApiError } from "@/lib/data";
import { checkSlidingRateLimit } from "@/lib/domain/rate-limit";
import { getClientIp, noStoreJson } from "@/lib/security/http";
import { enforceTurnstileIfConfigured } from "@/lib/security/turnstile";

const resendSchema = z.object({
  email: z.string().trim().email("Vui lòng nhập email hợp lệ.").max(254),
  next: z.string().max(500).optional(),
  turnstileToken: z.string().max(4096).optional(),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { email, next, turnstileToken } = resendSchema.parse(body);

    const ip = getClientIp(req);
    const normalizedEmail = email.toLowerCase();
    const [ipLimit, emailLimit] = await Promise.all([
      checkSlidingRateLimit(`auth:resend:ip:${ip}`, 5, 15 * 60_000),
      checkSlidingRateLimit(`auth:resend:email:${normalizedEmail}`, 3, 15 * 60_000),
    ]);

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

    const turnstileError = await enforceTurnstileIfConfigured({
      request: req,
      token: turnstileToken,
      expectedAction: "resend",
    });
    if (turnstileError) return turnstileError;

    const repo = getRepository();
    const result = await repo.resendVerificationEmail(normalizedEmail, next);
    return noStoreJson(result);
  } catch (err) {
    return handleApiError(err);
  }
}


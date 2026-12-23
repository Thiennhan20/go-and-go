import { z } from "zod";
import { getRepository, handleApiError } from "@/lib/data";
import { assertRegistrationsAllowed } from "@/lib/data/app-settings";
import { checkSlidingRateLimit } from "@/lib/domain/rate-limit";
import { friendlyPasswordSchema, getClientIp, noStoreJson } from "@/lib/security/http";
import { enforceTurnstileIfConfigured } from "@/lib/security/turnstile";

const registerSchema = z.object({
  email: z.string().trim().email("Vui lòng nhập email hợp lệ.").max(254),
  password: friendlyPasswordSchema,
  displayName: z
    .string()
    .trim()
    .min(1, "Vui lòng nhập tên hiển thị.")
    .max(50, "Tên hiển thị tối đa 50 ký tự."),
  next: z.string().max(500).optional(),
  turnstileToken: z.string().max(4096).optional(),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { email, password, displayName, next, turnstileToken } = registerSchema.parse(body);

    const ip = getClientIp(req);
    const normalizedEmail = email.toLowerCase();
    const [ipLimit, emailLimit] = await Promise.all([
      checkSlidingRateLimit(`auth:register:ip:${ip}`, 8, 15 * 60_000),
      checkSlidingRateLimit(`auth:register:email:${normalizedEmail}`, 5, 15 * 60_000),
    ]);

    if (!ipLimit.allowed || !emailLimit.allowed) {
      const retryAfter = Math.max(ipLimit.retryAfterSeconds, emailLimit.retryAfterSeconds);
      return noStoreJson(
        {
          error: {
            code: "RATE_LIMITED",
            message: `Bạn thao tác quá nhanh. Vui lòng thử lại sau ${retryAfter} giây.`,
          },
        },
        { status: 429, headers: { "Retry-After": String(retryAfter) } },
      );
    }

    const turnstileError = await enforceTurnstileIfConfigured({
      request: req,
      token: turnstileToken,
      expectedAction: "register",
    });
    if (turnstileError) return turnstileError;

    await assertRegistrationsAllowed();

    const repo = getRepository();
    const result = await repo.registerWithPassword({
      email: normalizedEmail,
      password,
      displayName,
      nextPath: next,
    });
    return noStoreJson(result, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}


import { z } from "zod";
import { getRepository, handleApiError } from "@/lib/data";
import { checkSlidingRateLimit } from "@/lib/domain/rate-limit";
import { getClientIp, noStoreJson } from "@/lib/security/http";

const loginSchema = z.object({
  email: z.string().trim().email("Vui lòng nhập email hợp lệ.").max(254),
  password: z.string().min(1, "Vui lòng nhập mật khẩu.").max(128),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { email, password } = loginSchema.parse(body);

    const ip = getClientIp(req);
    const normalizedEmail = email.toLowerCase();
    const [ipLimit, emailLimit] = await Promise.all([
      checkSlidingRateLimit(`auth:login:ip:${ip}`, 15, 15 * 60_000),
      checkSlidingRateLimit(`auth:login:email:${normalizedEmail}`, 8, 15 * 60_000),
    ]);

    if (!ipLimit.allowed || !emailLimit.allowed) {
      const retryAfter = Math.max(ipLimit.retryAfterSeconds, emailLimit.retryAfterSeconds);
      return noStoreJson(
        {
          error: {
            code: "RATE_LIMITED",
            message: `Bạn thử đăng nhập quá nhiều lần. Vui lòng đợi ${retryAfter} giây rồi thử lại.`,
          },
        },
        { status: 429, headers: { "Retry-After": String(retryAfter) } },
      );
    }

    const repo = getRepository();
    const result = await repo.loginWithPassword(normalizedEmail, password);
    return noStoreJson(result);
  } catch (err) {
    return handleApiError(err);
  }
}


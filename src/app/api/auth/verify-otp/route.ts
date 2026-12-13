import { z } from "zod";
import { getRepository, handleApiError } from "@/lib/data";
import { checkSlidingRateLimit } from "@/lib/domain/rate-limit";
import { getClientIp, noStoreJson } from "@/lib/security/http";

const verifySchema = z.object({
  email: z.string().trim().email("Email chưa hợp lệ.").max(254),
  token: z.string().trim().min(4, "Mã xác minh gồm 6 chữ số.").max(12),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { email, token } = verifySchema.parse(body);

    const ip = getClientIp(req);
    const normalizedEmail = email.toLowerCase();
    const [ipLimit, emailLimit] = await Promise.all([
      checkSlidingRateLimit(`auth:verify:ip:${ip}`, 12, 15 * 60_000),
      checkSlidingRateLimit(`auth:verify:email:${normalizedEmail}`, 8, 15 * 60_000),
    ]);

    if (!ipLimit.allowed || !emailLimit.allowed) {
      const retryAfter = Math.max(ipLimit.retryAfterSeconds, emailLimit.retryAfterSeconds);
      return noStoreJson(
        {
          error: {
            code: "RATE_LIMITED",
            message: `Bạn nhập mã quá nhiều lần. Vui lòng đợi ${retryAfter} giây rồi thử lại.`,
          },
        },
        { status: 429, headers: { "Retry-After": String(retryAfter) } },
      );
    }

    const repo = getRepository();
    const result = await repo.verifyOtp(normalizedEmail, token);
    return noStoreJson(result);
  } catch (err) {
    return handleApiError(err);
  }
}

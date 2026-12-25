import { classifySeasonalCronOutcome, runScheduledSeasonalPreparation } from "@/lib/data/seasonal";
import { checkSlidingRateLimit } from "@/lib/domain/rate-limit";
import { getCronSecret } from "@/lib/env";
import { getClientIp, noStoreJson } from "@/lib/security/http";
import crypto from "node:crypto";

function verifyBearerSecret(authHeader: string | null, expectedSecret: string): boolean {
  if (!authHeader || !expectedSecret) return false;
  const prefix = "Bearer ";
  if (!authHeader.startsWith(prefix)) return false;
  const provided = authHeader.slice(prefix.length).trim();
  if (!provided) return false;

  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expectedSecret, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function POST(req: Request) {
  const ip = getClientIp(req);
  const limit = await checkSlidingRateLimit(`cron:seasonal-prepare:ip:${ip}`, 10, 15 * 60_000);
  if (!limit.allowed) {
    return noStoreJson(
      {
        error: {
          code: "RATE_LIMITED",
          message: `Yêu cầu quá nhanh. Vui lòng thử lại sau ${limit.retryAfterSeconds} giây.`,
        },
      },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }

  const expected = getCronSecret();
  if (!expected) {
    return noStoreJson(
      { error: { code: "CRON_NOT_CONFIGURED", message: "Chưa cấu hình CRON_SECRET." } },
      { status: 503 },
    );
  }

  if (!verifyBearerSecret(req.headers.get("authorization"), expected)) {
    return noStoreJson(
      { error: { code: "UNAUTHORIZED", message: "Token cron không hợp lệ." } },
      { status: 401 },
    );
  }

  try {
    const result = await runScheduledSeasonalPreparation({ req });
    const outcome = classifySeasonalCronOutcome(result);
    const httpStatus = outcome === "failed" ? 500 : outcome === "partial" ? 207 : 200;
    return noStoreJson(
      {
        ok: outcome !== "failed",
        status: outcome,
        ...result,
      },
      { status: httpStatus },
    );
  } catch (err) {
    console.error("[CRON_SEASONAL_PREPARE_ERROR]", err);
    return noStoreJson(
      {
        ok: false,
        status: "failed",
        error: {
          code: "CRON_PREPARE_FAILED",
          message: "Không thể chạy tiến trình chuẩn bị hiệu ứng mùa lễ.",
        },
      },
      { status: 500 },
    );
  }
}


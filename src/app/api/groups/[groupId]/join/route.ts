import { z } from "zod";
import { getRepository, handleApiError } from "@/lib/data";
import { checkSlidingRateLimit } from "@/lib/domain/rate-limit";
import { getClientIp, noStoreJson } from "@/lib/security/http";
import { ROOM_PASSWORD_MAX_LENGTH } from "@/lib/security/room-password";

const joinBodySchema = z.object({
  password: z.string().trim().max(ROOM_PASSWORD_MAX_LENGTH).optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ groupId: string }> },
) {
  try {
    const { groupId } = await context.params;

    let password: string | undefined;
    const contentType = req.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      const raw = await req.json().catch(() => null);
      if (raw && typeof raw === "object") {
        password = joinBodySchema.parse(raw).password;
      }
    }

    if (password !== undefined) {
      const ip = getClientIp(req);
      const limit = await checkSlidingRateLimit(
        `room:unlock:${ip}:${groupId}`,
        8,
        10 * 60_000,
      );
      if (!limit.allowed) {
        return noStoreJson(
          {
            error: {
              code: "RATE_LIMITED",
              message: `Bạn thử mật khẩu quá nhiều lần. Vui lòng đợi ${limit.retryAfterSeconds} giây.`,
            },
          },
          { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
        );
      }
    }

    const repo = getRepository();
    const result = await repo.joinGroup(groupId, password);
    return noStoreJson(result);
  } catch (err) {
    return handleApiError(err);
  }
}


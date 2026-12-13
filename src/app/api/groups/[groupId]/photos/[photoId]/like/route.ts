import { getRepository, handleApiError } from "@/lib/data";
import { checkSlidingRateLimit } from "@/lib/domain/rate-limit";
import { getClientIp, noStoreJson } from "@/lib/security/http";

export async function POST(
  req: Request,
  context: { params: Promise<{ groupId: string; photoId: string }> },
) {
  try {
    const { groupId, photoId } = await context.params;
    const ip = getClientIp(req);
    const limit = await checkSlidingRateLimit(`photo:like:${ip}:${groupId}`, 60, 60_000);
    if (!limit.allowed) {
      return noStoreJson(
        {
          error: {
            code: "RATE_LIMITED",
            message: `Bạn thao tác quá nhanh. Vui lòng thử lại sau ${limit.retryAfterSeconds} giây.`,
          },
        },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
      );
    }

    const repo = getRepository();
    const result = await repo.togglePhotoLike(groupId, photoId);
    return noStoreJson(result);
  } catch (err) {
    return handleApiError(err);
  }
}


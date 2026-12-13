import { z } from "zod";
import { getRepository, handleApiError } from "@/lib/data";
import { clampPageLimit } from "@/lib/domain/pagination";
import { checkSlidingRateLimit } from "@/lib/domain/rate-limit";
import { getClientIp, noStoreJson } from "@/lib/security/http";

const addCommentSchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, "Vui lòng nhập nội dung bình luận.")
    .max(500, "Bình luận tối đa 500 ký tự."),
});

export async function GET(
  req: Request,
  context: { params: Promise<{ groupId: string }> },
) {
  try {
    const { groupId } = await context.params;
    const { searchParams } = new URL(req.url);
    const before = searchParams.get("before");
    const rawLimit = searchParams.get("limit");
    const repo = getRepository();

    if (before !== null || rawLimit !== null) {
      const limit = clampPageLimit(rawLimit, 20, 50);
      const page = await repo.listRoomCommentsPage(groupId, { before, limit });
      return noStoreJson(page);
    }

    const comments = await repo.listRoomComments(groupId);
    return noStoreJson({ comments });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(
  req: Request,
  context: { params: Promise<{ groupId: string }> },
) {
  try {
    const { groupId } = await context.params;
    const ip = getClientIp(req);
    const limit = await checkSlidingRateLimit(`room:comment:${ip}:${groupId}`, 30, 60_000);
    if (!limit.allowed) {
      return noStoreJson(
        {
          error: {
            code: "RATE_LIMITED",
            message: `Bạn bình luận quá nhanh. Vui lòng đợi ${limit.retryAfterSeconds} giây.`,
          },
        },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
      );
    }

    const body = await req.json();
    const { content } = addCommentSchema.parse(body);
    const repo = getRepository();
    const comment = await repo.addRoomComment(groupId, content);
    return noStoreJson({ comment }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}


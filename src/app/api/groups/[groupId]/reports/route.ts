import { z } from "zod";
import { getRepository, handleApiError } from "@/lib/data";
import { checkSlidingRateLimit } from "@/lib/domain/rate-limit";
import { MAX_REPORT_DETAILS_LENGTH, REPORT_REASONS } from "@/lib/domain/reports";
import { getClientIp, noStoreJson } from "@/lib/security/http";

const reportSchema = z.object({
  targetType: z.enum(["photo", "comment"]),
  targetId: z.string().uuid(),
  reason: z.enum(REPORT_REASONS),
  details: z.string().max(MAX_REPORT_DETAILS_LENGTH).nullable().optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ groupId: string }> },
) {
  try {
    const { groupId } = await context.params;
    const ip = getClientIp(req);
    const limit = await checkSlidingRateLimit(`report:create:${ip}:${groupId}`, 10, 10 * 60_000);
    if (!limit.allowed) {
      return noStoreJson(
        {
          error: {
            code: "RATE_LIMITED",
            message: `Bạn gửi báo cáo hơi nhanh. Vui lòng đợi ${limit.retryAfterSeconds} giây rồi thử lại.`,
          },
        },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
      );
    }

    const body = reportSchema.parse(await req.json());
    const repo = getRepository();
    const result = await repo.createContentReport(groupId, body);
    return noStoreJson({ ok: true, id: result.id }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}


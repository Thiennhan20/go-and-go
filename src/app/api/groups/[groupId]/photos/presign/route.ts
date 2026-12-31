import { z } from "zod";
import { getRepository, handleApiError } from "@/lib/data";
import { assertPhotoUploadsAllowed } from "@/lib/data/app-settings";
import { MAX_POST_VIDEO_BYTES } from "@/lib/domain/media";
import { checkSlidingRateLimit } from "@/lib/domain/rate-limit";
import { getVerifiedAdminSession } from "@/lib/security/admin-auth";
import { getClientIp, noStoreJson } from "@/lib/security/http";

const presignSchema = z.object({
  sizeBytes: z.number().int().positive().max(MAX_POST_VIDEO_BYTES),
  thumbSizeBytes: z.number().int().positive().max(1024 * 1024).nullable().optional(),
  mimeType: z.string().min(1).max(100).nullable().optional(),
  mediaType: z.enum(["image", "video"]).nullable().optional(),
  fileName: z.string().max(255).nullable().optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ groupId: string }> },
) {
  try {
    const adminSession = await getVerifiedAdminSession();
    await assertPhotoUploadsAllowed(Boolean(adminSession));

    const { groupId } = await context.params;
    const ip = getClientIp(req);
    const limit = await checkSlidingRateLimit(`photo:presign:${ip}:${groupId}`, 30, 5 * 60_000);
    if (!limit.allowed) {
      return noStoreJson(
        {
          error: {
            code: "RATE_LIMITED",
            message: `Bạn tải ảnh lên hơi nhanh. Vui lòng đợi ${limit.retryAfterSeconds} giây rồi thử lại.`,
          },
        },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
      );
    }

    const body = await req.json();
    const input = presignSchema.parse(body);
    const repo = getRepository();
    const ticket = await repo.createDirectPhotoUploadTicket(groupId, input);
    return noStoreJson(ticket);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ groupId: string }> },
) {
  try {
    const { groupId } = await context.params;
    const { searchParams } = new URL(req.url);
    const photoId = z.string().uuid().parse(searchParams.get("photoId") ?? "");

    const ip = getClientIp(req);
    const limit = await checkSlidingRateLimit(`photo:presign:abort:${ip}:${groupId}`, 60, 5 * 60_000);
    if (!limit.allowed) {
      return noStoreJson(
        {
          error: {
            code: "RATE_LIMITED",
            message: `Bạn gửi yêu cầu quá nhanh. Vui lòng đợi ${limit.retryAfterSeconds} giây rồi thử lại.`,
          },
        },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
      );
    }

    const repo = getRepository();
    await repo.abortDirectPhotoUploadTicket(groupId, photoId);
    return noStoreJson({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}


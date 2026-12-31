import { getRepository, handleApiError } from "@/lib/data";
import { ImageValidationError, MAX_PHOTO_BYTES } from "@/lib/domain/image-sanitizer";
import { checkSlidingRateLimit } from "@/lib/domain/rate-limit";
import { getClientIp, noStoreJson } from "@/lib/security/http";

export async function POST(req: Request) {
  try {
    const ip = getClientIp(req);
    const limit = await checkSlidingRateLimit(`auth:avatar:${ip}`, 10, 10 * 60_000);
    if (!limit.allowed) {
      return noStoreJson(
        {
          error: {
            code: "RATE_LIMITED",
            message: `Bạn đổi ảnh đại diện hơi nhanh. Vui lòng đợi ${limit.retryAfterSeconds} giây rồi thử lại.`,
          },
        },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
      );
    }

    const formData = await req.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return noStoreJson(
        { error: { code: "MISSING_FILE", message: "Vui lòng chọn tệp ảnh đại diện." } },
        { status: 400 },
      );
    }
    if (file.size <= 0 || file.size > MAX_PHOTO_BYTES) {
      return noStoreJson(
        {
          error: {
            code: "INVALID_IMAGE",
            message: "Ảnh đại diện không hợp lệ hoặc vượt quá giới hạn 5 MB.",
          },
        },
        { status: 400 },
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const repo = getRepository();
    const profile = await repo.uploadAvatar(buffer);
    return noStoreJson({ profile }, { status: 201 });
  } catch (err) {
    if (err instanceof ImageValidationError) {
      return noStoreJson(
        { error: { code: "INVALID_IMAGE", message: err.message } },
        { status: 400 },
      );
    }
    return handleApiError(err);
  }
}

export async function DELETE() {
  try {
    const repo = getRepository();
    const profile = await repo.deleteAvatar();
    return noStoreJson({ profile });
  } catch (err) {
    return handleApiError(err);
  }
}


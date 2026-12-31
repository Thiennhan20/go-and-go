import { z } from "zod";
import { getRepository, handleApiError } from "@/lib/data";
import { assertPhotoUploadsAllowed } from "@/lib/data/app-settings";
import { ImageValidationError, MAX_THUMB_BYTES } from "@/lib/domain/image-sanitizer";
import {
  isVideoMime,
  MAX_POST_IMAGE_BYTES,
  MAX_VIDEO_DURATION_SECONDS,
} from "@/lib/domain/media";
import { clampPageLimit } from "@/lib/domain/pagination";
import { checkSlidingRateLimit } from "@/lib/domain/rate-limit";
import { getVerifiedAdminSession } from "@/lib/security/admin-auth";
import { getClientIp, noStoreJson, parseOptionalFloat } from "@/lib/security/http";

const commitDirectSchema = z.object({
  photoId: z.string().uuid(),
  objectKey: z.string().min(1).max(300),
  thumbKey: z.string().min(1).max(300).nullable().optional(),
  mimeType: z.string().min(1).max(100).nullable().optional(),
  mediaType: z.enum(["image", "video"]).nullable().optional(),
  durationSeconds: z.number().min(0).max(MAX_VIDEO_DURATION_SECONDS).nullable().optional(),
  width: z.number().int().positive().max(12000).nullable().optional(),
  height: z.number().int().positive().max(12000).nullable().optional(),
  caption: z.string().max(140).nullable().optional(),
  locationLabel: z.string().max(160).nullable().optional(),
  locationLat: z.number().min(-90).max(90).nullable().optional(),
  locationLng: z.number().min(-180).max(180).nullable().optional(),
});

export async function GET(
  req: Request,
  context: { params: Promise<{ groupId: string }> },
) {
  try {
    const { groupId } = await context.params;
    const { searchParams } = new URL(req.url);
    const cursor = searchParams.get("cursor");
    const limit = clampPageLimit(searchParams.get("limit"), 12, 30);

    const repo = getRepository();
    const page = await repo.listRoomPhotosPage(groupId, { cursor, limit });
    return noStoreJson(page);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(
  req: Request,
  context: { params: Promise<{ groupId: string }> },
) {
  try {
    const adminSession = await getVerifiedAdminSession();
    await assertPhotoUploadsAllowed(Boolean(adminSession));

    const { groupId } = await context.params;
    const ip = getClientIp(req);
    const limit = await checkSlidingRateLimit(`photo:upload:${ip}:${groupId}`, 30, 5 * 60_000);
    if (!limit.allowed) {
      return noStoreJson(
        {
          error: {
            code: "RATE_LIMITED",
            message: `Bạn đăng ảnh hơi nhanh. Vui lòng đợi ${limit.retryAfterSeconds} giây rồi thử lại.`,
          },
        },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
      );
    }

    const contentType = req.headers.get("content-type") || "";
    const repo = getRepository();

    if (contentType.includes("application/json")) {
      const body = await req.json();
      const input = commitDirectSchema.parse(body);
      const photo = await repo.commitDirectLunchPhoto(groupId, input);
      return noStoreJson({ photo }, { status: 201 });
    }

    const formData = await req.formData();
    const file = formData.get("file");
    const thumbFile = formData.get("thumb");
    const captionRaw = formData.get("caption");
    const locationLabelRaw = formData.get("locationLabel");
    const locationLat = parseOptionalFloat(formData.get("locationLat"));
    const locationLng = parseOptionalFloat(formData.get("locationLng"));

    if (!(file instanceof File)) {
      return noStoreJson(
        { error: { code: "MISSING_FILE", message: "Vui lòng chọn một tệp ảnh hoặc video." } },
        { status: 400 },
      );
    }
    if (isVideoMime(file.type)) {
      return noStoreJson(
        {
          error: {
            code: "VIDEO_REQUIRES_DIRECT_UPLOAD",
            message: "Video cần được tải trực tiếp lên Cloudflare R2. Vui lòng thử lại.",
          },
        },
        { status: 400 },
      );
    }
    if (file.size <= 0 || file.size > MAX_POST_IMAGE_BYTES) {
      return noStoreJson(
        {
          error: {
            code: "INVALID_IMAGE",
            message: "Tệp ảnh trống hoặc vượt quá giới hạn 15 MB.",
          },
        },
        { status: 400 },
      );
    }
    if (thumbFile instanceof File && thumbFile.size > MAX_THUMB_BYTES) {
      return noStoreJson(
        {
          error: {
            code: "INVALID_IMAGE",
            message: "Ảnh thu nhỏ vượt quá giới hạn 1 MB.",
          },
        },
        { status: 400 },
      );
    }

    const [arrayBuffer, thumbArrayBuffer] = await Promise.all([
      file.arrayBuffer(),
      thumbFile instanceof File && thumbFile.size > 0
        ? thumbFile.arrayBuffer()
        : Promise.resolve(null),
    ]);
    const buffer = Buffer.from(arrayBuffer);
    const thumbBuffer = thumbArrayBuffer ? Buffer.from(thumbArrayBuffer) : null;
    const caption = typeof captionRaw === "string" ? captionRaw : null;
    const locationLabel = typeof locationLabelRaw === "string" ? locationLabelRaw : null;

    const photo = await repo.uploadLunchPhoto(groupId, {
      fileBuffer: buffer,
      thumbBuffer,
      caption,
      locationLabel,
      locationLat,
      locationLng,
    });
    return noStoreJson({ photo }, { status: 201 });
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

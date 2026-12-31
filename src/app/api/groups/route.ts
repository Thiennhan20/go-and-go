import { z } from "zod";
import { getRepository, handleApiError } from "@/lib/data";
import { assertRoomCreationAllowed } from "@/lib/data/app-settings";
import { getVerifiedAdminSession } from "@/lib/security/admin-auth";
import { ImageValidationError, MAX_PHOTO_BYTES } from "@/lib/domain/image-sanitizer";
import { clampPageLimit } from "@/lib/domain/pagination";
import { checkSlidingRateLimit } from "@/lib/domain/rate-limit";
import {
  getClientIp,
  noStoreJson,
  parseOptionalFloat,
  parseOptionalString,
} from "@/lib/security/http";
import {
  ROOM_PASSWORD_MAX_LENGTH,
  ROOM_PASSWORD_MIN_LENGTH,
} from "@/lib/security/room-password";

const createGroupSchema = z.object({
  name: z
    .string()
    .trim()
    .max(80, "Tên phòng tối đa 80 ký tự.")
    .nullable()
    .optional(),
  visibility: z.enum(["public", "private"]).default("public"),
  meetingLat: z.number().min(-90).max(90).nullable().optional(),
  meetingLng: z.number().min(-180).max(180).nullable().optional(),
  meetingLabel: z.string().trim().max(160).nullable().optional(),
  roomPassword: z
    .string()
    .trim()
    .min(ROOM_PASSWORD_MIN_LENGTH, `Mật khẩu phòng cần ít nhất ${ROOM_PASSWORD_MIN_LENGTH} ký tự.`)
    .max(ROOM_PASSWORD_MAX_LENGTH, `Mật khẩu phòng tối đa ${ROOM_PASSWORD_MAX_LENGTH} ký tự.`)
    .nullable()
    .optional(),
});

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const mode = searchParams.get("mode");
    const repo = getRepository();

    if (mode === "switcher") {
      const groups = await repo.listMyGroupSwitcher();
      return noStoreJson({ groups });
    }

    const cursor = searchParams.get("cursor");
    const q = searchParams.get("q");
    const pinnedOnly = searchParams.get("pinnedOnly") === "1";
    const limit = clampPageLimit(searchParams.get("limit"), 12, 30);
    const page = await repo.listMyGroupsPage({ cursor, limit, q, pinnedOnly });
    return noStoreJson({
      items: page.items,
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const adminSession = await getVerifiedAdminSession();
    await assertRoomCreationAllowed(Boolean(adminSession));

    const ip = getClientIp(req);
    const limit = await checkSlidingRateLimit(`room:create:${ip}`, 10, 10 * 60_000);
    if (!limit.allowed) {
      return noStoreJson(
        {
          error: {
            code: "RATE_LIMITED",
            message: `Bạn tạo phòng hơi nhanh. Vui lòng đợi ${limit.retryAfterSeconds} giây rồi thử lại.`,
          },
        },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
      );
    }

    const contentType = req.headers.get("content-type") || "";
    if (!contentType.includes("multipart/form-data")) {
      return noStoreJson(
        {
          error: {
            code: "MISSING_COVER",
            message: "Vui lòng gửi thông tin phòng kèm ảnh bìa.",
          },
        },
        { status: 400 },
      );
    }

    const formData = await req.formData();
    const coverEntry = formData.get("cover");
    if (!(coverEntry instanceof File) || coverEntry.size === 0) {
      return noStoreJson(
        {
          error: {
            code: "MISSING_COVER",
            message: "Vui lòng chọn ảnh bìa trước khi tạo phòng.",
          },
        },
        { status: 400 },
      );
    }
    if (coverEntry.size > MAX_PHOTO_BYTES) {
      return noStoreJson(
        {
          error: {
            code: "INVALID_IMAGE",
            message: "Ảnh bìa đã nén vượt quá giới hạn 5 MB. Vui lòng chọn ảnh khác.",
          },
        },
        { status: 400 },
      );
    }

    const meetingLat = parseOptionalFloat(formData.get("meetingLat"));
    const meetingLng = parseOptionalFloat(formData.get("meetingLng"));
    if ((meetingLat == null) !== (meetingLng == null)) {
      return noStoreJson(
        {
          error: {
            code: "INVALID_COORDS",
            message: "Tọa độ vị trí không hợp lệ.",
          },
        },
        { status: 400 },
      );
    }

    const rawName = parseOptionalString(formData.get("name"));
    const input = createGroupSchema.parse({
      name: rawName,
      visibility:
        typeof formData.get("visibility") === "string"
          ? formData.get("visibility")
          : "public",
      meetingLat: meetingLat ?? null,
      meetingLng: meetingLng ?? null,
      meetingLabel: parseOptionalString(formData.get("meetingLabel")),
      roomPassword: parseOptionalString(formData.get("roomPassword")),
    });

    if (input.visibility === "private" && !input.roomPassword) {
      return noStoreJson(
        {
          error: {
            code: "ROOM_PASSWORD_REQUIRED",
            message: `Phòng riêng tư cần đặt mật khẩu tối thiểu ${ROOM_PASSWORD_MIN_LENGTH} ký tự.`,
          },
        },
        { status: 400 },
      );
    }

    const coverBuffer = Buffer.from(await coverEntry.arrayBuffer());
    const repo = getRepository();
    const group = await repo.createGroup({
      ...input,
      coverBuffer,
    });
    return noStoreJson({ group }, { status: 201 });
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

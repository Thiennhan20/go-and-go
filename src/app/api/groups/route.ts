import { z } from "zod";
import { getRepository, handleApiError } from "@/lib/data";
import { ImageValidationError } from "@/lib/domain/image-sanitizer";
import { clampPageLimit } from "@/lib/domain/pagination";
import { noStoreJson } from "@/lib/security/http";

const createGroupSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Vui lòng nhập tên phòng.")
    .max(80, "Tên phòng tối đa 80 ký tự."),
  visibility: z.enum(["public", "private"]).default("public"),
  sessionType: z
    .enum(["morning", "lunch", "afternoon", "evening", "hangout"])
    .default("hangout"),
  description: z.string().trim().max(240).nullable().optional(),
  meetingLat: z.number().min(-90).max(90).nullable().optional(),
  meetingLng: z.number().min(-180).max(180).nullable().optional(),
  meetingLabel: z.string().trim().max(160).nullable().optional(),
  searchRadiusM: z.number().int().min(200).max(10000).optional(),
});

function parseOptionalFloat(raw: FormDataEntryValue | null): number | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const num = Number(raw);
  return Number.isFinite(num) ? num : null;
}

function parseOptionalInt(raw: FormDataEntryValue | null): number | undefined {
  if (typeof raw !== "string" || !raw.trim()) return undefined;
  const num = Number(raw);
  return Number.isFinite(num) ? Math.round(num) : undefined;
}

function parseOptionalString(raw: FormDataEntryValue | null): string | null {
  return typeof raw === "string" && raw.trim() ? raw.trim() : null;
}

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
    const limit = clampPageLimit(searchParams.get("limit"), 12, 30);
    const page = await repo.listMyGroupsPage({ cursor, limit });
    return noStoreJson({
      items: page.items,
      groups: page.items,
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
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

    const input = createGroupSchema.parse({
      name: typeof formData.get("name") === "string" ? formData.get("name") : "",
      visibility:
        typeof formData.get("visibility") === "string"
          ? formData.get("visibility")
          : "public",
      sessionType:
        typeof formData.get("sessionType") === "string"
          ? formData.get("sessionType")
          : "hangout",
      description: parseOptionalString(formData.get("description")),
      meetingLat: parseOptionalFloat(formData.get("meetingLat")),
      meetingLng: parseOptionalFloat(formData.get("meetingLng")),
      meetingLabel: parseOptionalString(formData.get("meetingLabel")),
      searchRadiusM: parseOptionalInt(formData.get("searchRadiusM")),
    });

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

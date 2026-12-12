import { NextResponse } from "next/server";
import { z } from "zod";
import { getRepository, handleApiError } from "@/lib/data";
import { ImageValidationError } from "@/lib/domain/image-sanitizer";

const commitDirectSchema = z.object({
  photoId: z.string().uuid(),
  objectKey: z.string().min(1).max(300),
  thumbKey: z.string().min(1).max(300).nullable().optional(),
  width: z.number().int().positive().max(12000).nullable().optional(),
  height: z.number().int().positive().max(12000).nullable().optional(),
  caption: z.string().max(140).nullable().optional(),
  locationLabel: z.string().max(160).nullable().optional(),
  locationLat: z.number().min(-90).max(90).nullable().optional(),
  locationLng: z.number().min(-180).max(180).nullable().optional(),
});

function parseOptionalFloat(raw: FormDataEntryValue | null): number | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const num = Number(raw);
  return Number.isFinite(num) ? num : null;
}

export async function POST(
  req: Request,
  context: { params: Promise<{ groupId: string; pollId: string }> },
) {
  try {
    const { groupId, pollId } = await context.params;
    const contentType = req.headers.get("content-type") || "";
    const repo = getRepository();

    if (contentType.includes("application/json")) {
      const body = await req.json();
      const input = commitDirectSchema.parse(body);
      const photo = await repo.commitDirectLunchPhoto(groupId, pollId, input);
      return NextResponse.json({ photo }, { status: 201 });
    }

    const formData = await req.formData();
    const file = formData.get("file");
    const thumbFile = formData.get("thumb");
    const captionRaw = formData.get("caption");
    const locationLabelRaw = formData.get("locationLabel");
    const locationLat = parseOptionalFloat(formData.get("locationLat"));
    const locationLng = parseOptionalFloat(formData.get("locationLng"));

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: { code: "MISSING_FILE", message: "Vui lòng chọn một tệp ảnh." } },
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

    const photo = await repo.uploadLunchPhoto(groupId, pollId, {
      fileBuffer: buffer,
      thumbBuffer,
      caption,
      locationLabel,
      locationLat,
      locationLng,
    });
    return NextResponse.json({ photo }, { status: 201 });
  } catch (err) {
    if (err instanceof ImageValidationError) {
      return NextResponse.json(
        { error: { code: "INVALID_IMAGE", message: err.message } },
        { status: 400 },
      );
    }
    return handleApiError(err);
  }
}

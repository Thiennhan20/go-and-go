import { NextResponse } from "next/server";
import { getRepository, handleApiError } from "@/lib/data";
import { ImageValidationError } from "@/lib/domain/image-sanitizer";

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
    const formData = await req.formData();
    const file = formData.get("file");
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

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const caption = typeof captionRaw === "string" ? captionRaw : null;
    const locationLabel = typeof locationLabelRaw === "string" ? locationLabelRaw : null;

    const repo = getRepository();
    const photo = await repo.uploadLunchPhoto(groupId, pollId, {
      fileBuffer: buffer,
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

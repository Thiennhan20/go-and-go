import { getRepository, handleApiError } from "@/lib/data";
import { ImageValidationError } from "@/lib/domain/image-sanitizer";
import { noStoreJson } from "@/lib/security/http";

export async function POST(req: Request) {
  try {
    const formData = await req.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return noStoreJson(
        { error: { code: "MISSING_FILE", message: "Vui lòng chọn tệp ảnh đại diện." } },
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


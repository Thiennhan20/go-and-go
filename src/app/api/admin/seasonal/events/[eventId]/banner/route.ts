import { handleApiError } from "@/lib/data";
import { uploadManualSeasonalBanner } from "@/lib/data/seasonal";
import { ImageValidationError } from "@/lib/domain/image-sanitizer";
import { requireAdminApi } from "@/lib/security/admin-auth";
import { noStoreJson } from "@/lib/security/http";

export async function POST(
  req: Request,
  context: { params: Promise<{ eventId: string }> },
) {
  try {
    const admin = await requireAdminApi(req, {
      rateLimitBucket: "seasonal-banner-upload",
      maxHits: 20,
      windowMs: 60 * 60_000,
    });
    const { eventId } = await context.params;

    const formData = await req.formData();
    const file = formData.get("banner");
    if (!(file instanceof File) || file.size === 0) {
      return noStoreJson(
        { error: { code: "MISSING_IMAGE", message: "Vui lòng chọn ảnh banner để tải lên." } },
        { status: 400 },
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const result = await uploadManualSeasonalBanner(
      admin.adminClient,
      admin,
      eventId,
      buffer,
      req,
    );
    return noStoreJson(result);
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


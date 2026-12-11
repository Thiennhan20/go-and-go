import { z } from "zod";
import { getRepository, handleApiError } from "@/lib/data";
import { noStoreJson } from "@/lib/security/http";

const updateProfileSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(1, "Vui lòng nhập tên hiển thị.")
    .max(50, "Tên hiển thị tối đa 50 ký tự."),
});

export async function GET() {
  try {
    const repo = getRepository();
    const profile = await repo.getCurrentProfile();
    if (!profile) {
      return noStoreJson({ profile: null }, { status: 401 });
    }
    return noStoreJson({ profile });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const body = await req.json();
    const { displayName } = updateProfileSchema.parse(body);
    const repo = getRepository();
    const profile = await repo.updateDisplayName(displayName);
    return noStoreJson({ profile });
  } catch (err) {
    return handleApiError(err);
  }
}

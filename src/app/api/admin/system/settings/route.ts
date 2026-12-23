import { z } from "zod";
import { handleApiError } from "@/lib/data";
import { getAppSettings, updateAppSettings } from "@/lib/data/app-settings";
import { requireAdminApi } from "@/lib/security/admin-auth";
import { noStoreJson } from "@/lib/security/http";

const patchSettingsSchema = z.object({
  maintenanceMode: z.boolean().optional(),
  maintenanceMessage: z.string().trim().max(320).optional(),
  allowRegistrations: z.boolean().optional(),
  allowRoomCreation: z.boolean().optional(),
  allowPhotoUploads: z.boolean().optional(),
  globalNoticeEnabled: z.boolean().optional(),
  globalNoticeText: z.string().trim().max(280).optional(),
  globalNoticeTone: z.enum(["info", "warning", "danger", "success"]).optional(),
});

export async function GET() {
  try {
    const admin = await requireAdminApi();
    const settings = await getAppSettings(admin.adminClient);
    return noStoreJson({ settings });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const admin = await requireAdminApi(req, {
      requireSuperAdmin: true,
      rateLimitBucket: "system-settings",
      maxHits: 30,
      windowMs: 5 * 60_000,
    });
    const body = patchSettingsSchema.parse(await req.json());
    const settings = await updateAppSettings(admin.adminClient, admin, body, req);
    return noStoreJson({ settings });
  } catch (err) {
    return handleApiError(err);
  }
}


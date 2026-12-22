import { z } from "zod";
import { handleApiError } from "@/lib/data";
import { generateSeasonalRevision } from "@/lib/data/seasonal";
import { requireAdminApi } from "@/lib/security/admin-auth";
import { noStoreJson } from "@/lib/security/http";

const chatSchema = z.object({
  message: z.string().trim().min(2, "Vui lòng nhập yêu cầu chỉnh sửa.").max(600),
  regenerateBanner: z.boolean().optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ eventId: string }> },
) {
  try {
    const admin = await requireAdminApi(req, {
      rateLimitBucket: "seasonal-ai-chat",
      maxHits: 20,
      windowMs: 60 * 60_000,
    });
    const { eventId } = await context.params;
    const body = chatSchema.parse(await req.json());
    const result = await generateSeasonalRevision(admin.adminClient, {
      eventId,
      source: "admin_chat",
      mode: "refine",
      userInstruction: body.message,
      regenerateBanner: body.regenerateBanner,
      actor: admin,
      req,
    });
    return noStoreJson(result);
  } catch (err) {
    return handleApiError(err);
  }
}


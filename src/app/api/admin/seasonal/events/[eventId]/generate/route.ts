import { z } from "zod";
import { handleApiError } from "@/lib/data";
import { generateSeasonalRevision } from "@/lib/data/seasonal";
import { requireAdminApi } from "@/lib/security/admin-auth";
import { noStoreJson } from "@/lib/security/http";

const generateSchema = z.object({
  instruction: z.string().trim().max(500).optional(),
  regenerateBanner: z.boolean().optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ eventId: string }> },
) {
  try {
    const admin = await requireAdminApi(req, {
      rateLimitBucket: "seasonal-ai-generate",
      maxHits: 20,
      windowMs: 60 * 60_000,
    });
    const { eventId } = await context.params;
    const body = generateSchema.parse(await req.json().catch(() => ({})));
    const result = await generateSeasonalRevision(admin.adminClient, {
      eventId,
      source: "admin_generate",
      mode: "initial",
      userInstruction: body.instruction,
      regenerateBanner: body.regenerateBanner,
      actor: admin,
      req,
    });
    return noStoreJson(result);
  } catch (err) {
    return handleApiError(err);
  }
}


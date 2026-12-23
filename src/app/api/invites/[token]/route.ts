import { getRepository, handleApiError } from "@/lib/data";
import { noStoreJson } from "@/lib/security/http";

export async function GET(
  _req: Request,
  context: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await context.params;
    const repo = getRepository();
    const preview = await repo.previewInvite(token);
    return noStoreJson(preview);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(
  _req: Request,
  context: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await context.params;
    const repo = getRepository();
    const result = await repo.joinGroupByInvite(token);
    return noStoreJson(result);
  } catch (err) {
    return handleApiError(err);
  }
}

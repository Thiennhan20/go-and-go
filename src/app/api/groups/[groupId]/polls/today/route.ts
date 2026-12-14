import { getRepository, handleApiError } from "@/lib/data";
import { noStoreJson } from "@/lib/security/http";

export async function GET(
  _req: Request,
  context: { params: Promise<{ groupId: string }> },
) {
  try {
    const { groupId } = await context.params;
    const repo = getRepository();
    const payload = await repo.getTodayPoll(groupId);
    return noStoreJson(payload);
  } catch (err) {
    return handleApiError(err);
  }
}


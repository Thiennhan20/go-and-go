import { getRepository, handleApiError } from "@/lib/data";
import { noStoreJson } from "@/lib/security/http";

export async function GET(
  _req: Request,
  context: { params: Promise<{ groupId: string; pollId: string }> },
) {
  try {
    const { groupId, pollId } = await context.params;
    const repo = getRepository();
    const pollDetail = await repo.getPollDetail(groupId, pollId);
    return noStoreJson({ pollDetail });
  } catch (err) {
    return handleApiError(err);
  }
}


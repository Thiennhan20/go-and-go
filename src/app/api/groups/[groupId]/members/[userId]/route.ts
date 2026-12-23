import { getRepository, handleApiError } from "@/lib/data";
import { noStoreJson } from "@/lib/security/http";

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ groupId: string; userId: string }> },
) {
  try {
    const { groupId, userId } = await context.params;
    const repo = getRepository();
    await repo.removeMember(groupId, userId);
    return noStoreJson({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}

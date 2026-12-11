import { getRepository, handleApiError } from "@/lib/data";
import { noStoreJson } from "@/lib/security/http";

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ groupId: string; commentId: string }> },
) {
  try {
    const { groupId, commentId } = await context.params;
    const repo = getRepository();
    await repo.deleteRoomComment(groupId, commentId);
    return noStoreJson({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}


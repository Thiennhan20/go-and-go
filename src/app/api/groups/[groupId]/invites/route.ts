import { getRepository, handleApiError } from "@/lib/data";
import { noStoreJson } from "@/lib/security/http";

export async function POST(
  _req: Request,
  context: { params: Promise<{ groupId: string }> },
) {
  try {
    const { groupId } = await context.params;
    const repo = getRepository();
    const invite = await repo.createOrRotateInvite(groupId);
    return noStoreJson({ invite }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ groupId: string }> },
) {
  try {
    const { groupId } = await context.params;
    const repo = getRepository();
    await repo.revokeActiveInvite(groupId);
    return noStoreJson({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}

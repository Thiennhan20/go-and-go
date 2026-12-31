import { getRepository, handleApiError } from "@/lib/data";
import { noStoreJson } from "@/lib/security/http";

export async function GET(
  req: Request,
  context: { params: Promise<{ groupId: string; photoId: string }> },
) {
  try {
    const { groupId, photoId } = await context.params;
    const { searchParams } = new URL(req.url);
    const download = searchParams.get("download") === "1";
    const repo = getRepository();
    const signedUrl = await repo.refreshPhotoSignedUrl(groupId, photoId, { download });
    return noStoreJson({ signedUrl });
  } catch (err) {
    return handleApiError(err);
  }
}

import { getRepository, handleApiError } from "@/lib/data";
import { noStoreJson } from "@/lib/security/http";

export async function POST() {
  try {
    const repo = getRepository();
    await repo.logout();
    return noStoreJson({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}

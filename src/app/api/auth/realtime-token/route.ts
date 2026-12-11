import { getRepository, handleApiError } from "@/lib/data";
import { noStoreJson } from "@/lib/security/http";

export async function GET() {
  try {
    const repo = getRepository();
    const token = await repo.getRealtimeAccessToken();
    return noStoreJson(token);
  } catch (err) {
    return handleApiError(err);
  }
}


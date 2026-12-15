import { checkSlidingRateLimit } from "@/lib/domain/rate-limit";
import { searchLocationQuery } from "@/lib/location/geocoding-server";
import { getClientIp, noStoreJson } from "@/lib/security/http";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const query = (searchParams.get("q") || "").trim();

  if (query.length < 2) {
    return noStoreJson({ items: [] });
  }
  if (query.length > 120) {
    return noStoreJson(
      { error: { code: "QUERY_TOO_LONG", message: "Từ khóa tìm kiếm tối đa 120 ký tự." } },
      { status: 400 },
    );
  }

  const ip = getClientIp(req);
  const limit = await checkSlidingRateLimit(`geo:search:${ip}`, 20, 60_000);
  if (!limit.allowed) {
    return noStoreJson(
      {
        error: {
          code: "RATE_LIMITED",
          message: "Bạn tìm kiếm hơi nhanh, vui lòng thử lại sau ít giây.",
        },
      },
      { status: 429 },
    );
  }

  const items = await searchLocationQuery(query);
  return noStoreJson({ items });
}


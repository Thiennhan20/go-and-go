import { checkSlidingRateLimit } from "@/lib/domain/rate-limit";
import { reverseGeocodeCoords } from "@/lib/location/geocoding-server";
import { getClientIp, noStoreJson } from "@/lib/security/http";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const rawLat = searchParams.get("lat");
  const rawLng = searchParams.get("lng");

  if (!rawLat || !rawLng) {
    return noStoreJson(
      { error: { code: "INVALID_COORDS", message: "Thiếu tọa độ cần tra cứu." } },
      { status: 400 },
    );
  }

  const lat = Number(rawLat);
  const lng = Number(rawLng);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return noStoreJson(
      { error: { code: "INVALID_COORDS", message: "Tọa độ không hợp lệ." } },
      { status: 400 },
    );
  }

  const ip = getClientIp(req);
  const limit = await checkSlidingRateLimit(`geo:reverse:${ip}`, 30, 60_000);
  if (!limit.allowed) {
    return noStoreJson(
      {
        error: {
          code: "RATE_LIMITED",
          message: "Bạn thao tác bản đồ hơi nhanh, vui lòng thử lại sau ít giây.",
        },
      },
      { status: 429 },
    );
  }

  const result = await reverseGeocodeCoords(lat, lng);
  return noStoreJson(result);
}


export function isValidLatLng(lat: unknown, lng: unknown): boolean {
  if (typeof lat !== "number" || typeof lng !== "number") return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  return lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

export function buildGoogleMapsPlaceUrl(params: {
  name: string;
  address?: string | null;
  lat?: number | null;
  lng?: number | null;
}): string {
  // Ưu tiên tọa độ GPS/bản đồ chính xác nếu hợp lệ để tránh Google Maps tìm nhầm theo tên quán
  if (isValidLatLng(params.lat, params.lng)) {
    return `https://www.google.com/maps/search/?api=1&query=${params.lat},${params.lng}`;
  }
  const textQuery = [params.name, params.address].filter(Boolean).join(", ").trim();
  if (textQuery) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(textQuery)}`;
  }
  return "https://www.google.com/maps";
}

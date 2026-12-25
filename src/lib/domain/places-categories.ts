export function buildGoogleMapsPlaceUrl(params: {
  name: string;
  address?: string | null;
  lat?: number | null;
  lng?: number | null;
}): string {
  const textQuery = [params.name, params.address].filter(Boolean).join(", ");
  if (textQuery) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(textQuery)}`;
  }
  if (params.lat != null && params.lng != null) {
    return `https://www.google.com/maps/search/?api=1&query=${params.lat},${params.lng}`;
  }
  return "https://www.google.com/maps";
}

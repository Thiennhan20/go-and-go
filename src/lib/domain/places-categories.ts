import type { PlaceCategory } from "./types";

export interface CategoryMeta {
  id: PlaceCategory;
  label: string;
}

export const PLACE_CATEGORIES: Record<PlaceCategory, CategoryMeta> = {
  restaurant: {
    id: "restaurant",
    label: "Quán ăn",
  },
  cafe: {
    id: "cafe",
    label: "Cà phê",
  },
  takeaway: {
    id: "takeaway",
    label: "Đồ mang đi",
  },
  convenience: {
    id: "convenience",
    label: "Cửa hàng tiện lợi",
  },
  other: {
    id: "other",
    label: "Khác",
  },
};

export const FILTERABLE_CATEGORIES: CategoryMeta[] = [
  PLACE_CATEGORIES.restaurant,
  PLACE_CATEGORIES.cafe,
  PLACE_CATEGORIES.takeaway,
  PLACE_CATEGORIES.convenience,
];

export const ALL_PLACE_CATEGORIES: CategoryMeta[] = [
  ...FILTERABLE_CATEGORIES,
  PLACE_CATEGORIES.other,
];

export function getCategoryLabel(category: PlaceCategory): string {
  return PLACE_CATEGORIES[category]?.label ?? "Quán ăn";
}

export function buildGoogleMapsPlaceUrl(params: {
  googlePlaceId?: string | null;
  name: string;
  address?: string | null;
  lat?: number | null;
  lng?: number | null;
}): string {
  if (params.googlePlaceId) {
    const query = encodeURIComponent(params.name || "Quán ăn");
    return `https://www.google.com/maps/search/?api=1&query=${query}&query_place_id=${encodeURIComponent(params.googlePlaceId)}`;
  }
  const textQuery = [params.name, params.address].filter(Boolean).join(", ");
  if (textQuery) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(textQuery)}`;
  }
  if (params.lat != null && params.lng != null) {
    return `https://www.google.com/maps/search/?api=1&query=${params.lat},${params.lng}`;
  }
  return "https://www.google.com/maps";
}


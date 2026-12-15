import type { PlaceCategory } from "./types";

export interface CategoryMeta {
  id: PlaceCategory;
  label: string;
  googleIncludedTypes: string[];
}

export const PLACE_CATEGORIES: Record<PlaceCategory, CategoryMeta> = {
  restaurant: {
    id: "restaurant",
    label: "Quán ăn",
    googleIncludedTypes: ["restaurant", "meal_delivery"],
  },
  cafe: {
    id: "cafe",
    label: "Cà phê",
    googleIncludedTypes: ["cafe", "coffee_shop", "bakery"],
  },
  takeaway: {
    id: "takeaway",
    label: "Đồ mang đi",
    googleIncludedTypes: ["meal_takeaway", "fast_food_restaurant", "sandwich_shop"],
  },
  convenience: {
    id: "convenience",
    label: "Cửa hàng tiện lợi",
    googleIncludedTypes: ["convenience_store", "supermarket"],
  },
  other: {
    id: "other",
    label: "Khác",
    googleIncludedTypes: ["restaurant"],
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

export function inferCategoryFromGoogleTypes(
  primaryType?: string,
  types?: string[],
): PlaceCategory {
  const all = [primaryType, ...(types ?? [])].filter(Boolean) as string[];
  if (all.some((t) => t === "convenience_store" || t === "supermarket")) {
    return "convenience";
  }
  if (all.some((t) => t === "meal_takeaway" || t === "fast_food_restaurant" || t === "sandwich_shop")) {
    return "takeaway";
  }
  if (all.some((t) => t === "cafe" || t === "coffee_shop" || t === "bakery")) {
    return "cafe";
  }
  if (all.some((t) => t.includes("restaurant") || t === "food" || t === "meal_delivery")) {
    return "restaurant";
  }
  return "restaurant";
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


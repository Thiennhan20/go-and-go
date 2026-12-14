import {
  inferCategoryFromGoogleTypes,
  PLACE_CATEGORIES,
} from "../domain/places-categories";
import type {
  ExplorePlaceResult,
  GoogleAttribution,
  PlaceCategory,
  PlacesSearchResponse,
} from "../domain/types";
import { hasGooglePlacesKey } from "../env";
import { redisMGetJson, redisSetManyJson } from "../redis/client";

const PLACES_BASE_URL = "https://places.googleapis.com/v1";

const SEARCH_FIELD_MASK = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.location",
  "places.primaryType",
  "places.primaryTypeDisplayName",
  "places.types",
  "places.attributions",
].join(",");

const DETAILS_FIELD_MASK = [
  "id",
  "displayName",
  "formattedAddress",
  "location",
  "primaryType",
  "primaryTypeDisplayName",
  "types",
  "attributions",
].join(",");

interface GooglePlaceRaw {
  id?: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  location?: { latitude?: number; longitude?: number };
  primaryType?: string;
  primaryTypeDisplayName?: { text?: string };
  types?: string[];
  attributions?: Array<{ provider?: string; providerUri?: string }>;
}

export interface HydratedGoogleDetails {
  googlePlaceId: string;
  name: string;
  address: string | null;
  lat: number | null;
  lng: number | null;
  category: PlaceCategory;
  attributions: GoogleAttribution[];
}

const CACHE_TTL_MS = 10 * 60 * 1000;
const REDIS_DETAILS_TTL_SECONDS = 30 * 60;

function buildPlaceDetailCacheKey(placeId: string): string {
  return `cache:places:detail:v1:${placeId}`;
}

const globalForPlacesCache = globalThis as unknown as {
  __tddGooglePlacesCache?: Map<
    string,
    { expiresAt: number; details: HydratedGoogleDetails }
  >;
};

function getDetailsCache() {
  if (!globalForPlacesCache.__tddGooglePlacesCache) {
    globalForPlacesCache.__tddGooglePlacesCache = new Map();
  }
  return globalForPlacesCache.__tddGooglePlacesCache;
}

function normalizeAttributions(
  raw?: Array<{ provider?: string; providerUri?: string }>,
): GoogleAttribution[] {
  if (!raw || raw.length === 0) return [];
  return raw
    .filter((a) => Boolean(a.provider))
    .map((a) => ({
      provider: a.provider!,
      providerUri: a.providerUri,
    }));
}

function mapRawToExploreResult(raw: GooglePlaceRaw): ExplorePlaceResult | null {
  if (!raw.id || !raw.displayName?.text) {
    return null;
  }
  if (raw.location?.latitude == null || raw.location?.longitude == null) {
    return null;
  }

  return {
    googlePlaceId: raw.id,
    name: raw.displayName.text,
    address: raw.formattedAddress ?? null,
    category: inferCategoryFromGoogleTypes(raw.primaryType, raw.types),
    primaryTypeLabel: raw.primaryTypeDisplayName?.text ?? "Địa điểm ăn uống",
    lat: raw.location.latitude,
    lng: raw.location.longitude,
    attributions: normalizeAttributions(raw.attributions),
  };
}

export function deduplicatePlacesById(items: ExplorePlaceResult[]): ExplorePlaceResult[] {
  const seen = new Set<string>();
  const output: ExplorePlaceResult[] = [];
  for (const item of items) {
    if (seen.has(item.googlePlaceId)) continue;
    seen.add(item.googlePlaceId);
    output.push(item);
  }
  return output;
}

function classifyPlacesError(status: number, bodyText: string): PlacesSearchResponse["status"] {
  if (status === 429 || bodyText.includes("RESOURCE_EXHAUSTED")) {
    return "quota_exceeded";
  }
  if (status === 403 && bodyText.toLowerCase().includes("quota")) {
    return "quota_exceeded";
  }
  return "error";
}

export async function searchNearbyPlaces(params: {
  lat: number;
  lng: number;
  radiusM: number;
  category?: PlaceCategory | "all";
}): Promise<PlacesSearchResponse> {
  if (!hasGooglePlacesKey()) {
    return {
      status: "unconfigured",
      source: "nearby",
      message: "Tính năng tìm quán tự động tạm chưa khả dụng. Bạn vẫn có thể thêm quán thủ công.",
      results: [],
    };
  }

  const apiKey = process.env.GOOGLE_PLACES_API_KEY!;
  const includedTypes =
    params.category && params.category !== "all"
      ? PLACE_CATEGORIES[params.category].googleIncludedTypes
      : ["restaurant", "cafe", "meal_takeaway", "convenience_store", "bakery"];

  try {
    const response = await fetch(`${PLACES_BASE_URL}/places:searchNearby`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": apiKey,
        "X-Goog-FieldMask": SEARCH_FIELD_MASK,
      },
      body: JSON.stringify({
        languageCode: "vi",
        regionCode: "VN",
        maxResultCount: 15,
        includedTypes,
        rankPreference: "DISTANCE",
        locationRestriction: {
          circle: {
            center: { latitude: params.lat, longitude: params.lng },
            radius: Math.min(Math.max(params.radiusM, 200), 10000),
          },
        },
      }),
      cache: "no-store",
    });

    if (!response.ok) {
      const text = await response.text();
      const errStatus = classifyPlacesError(response.status, text);
      return {
        status: errStatus,
        source: "nearby",
        message:
          errStatus === "quota_exceeded"
            ? "Đã chạm giới hạn lượt gọi Google Places. Vui lòng thử lại sau hoặc thêm quán thủ công."
            : "Không thể tìm quán từ Google Places lúc này. Bạn có thể thêm quán thủ công.",
        results: [],
      };
    }

    const data = (await response.json()) as { places?: GooglePlaceRaw[] };
    const mapped = (data.places ?? [])
      .map(mapRawToExploreResult)
      .filter((x): x is ExplorePlaceResult => x !== null);

    return {
      status: "ok",
      source: "nearby",
      results: deduplicatePlacesById(mapped),
    };
  } catch {
    return {
      status: "error",
      source: "nearby",
      message: "Mất kết nối tới Google Places. Nhóm vẫn có thể thêm quán thủ công.",
      results: [],
    };
  }
}

export async function searchTextPlaces(params: {
  query: string;
  lat: number;
  lng: number;
  radiusM: number;
  category?: PlaceCategory | "all";
}): Promise<PlacesSearchResponse> {
  if (!hasGooglePlacesKey()) {
    return {
      status: "unconfigured",
      source: "text",
      message: "Tính năng tìm quán tự động tạm chưa khả dụng. Bạn vẫn có thể thêm quán thủ công.",
      results: [],
    };
  }

  const apiKey = process.env.GOOGLE_PLACES_API_KEY!;
  const includedType =
    params.category && params.category !== "all"
      ? PLACE_CATEGORIES[params.category].googleIncludedTypes[0]
      : undefined;

  try {
    const response = await fetch(`${PLACES_BASE_URL}/places:searchText`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": apiKey,
        "X-Goog-FieldMask": SEARCH_FIELD_MASK,
      },
      body: JSON.stringify({
        textQuery: params.query,
        languageCode: "vi",
        regionCode: "VN",
        pageSize: 15,
        ...(includedType ? { includedType } : {}),
        locationBias: {
          circle: {
            center: { latitude: params.lat, longitude: params.lng },
            radius: Math.min(Math.max(params.radiusM, 200), 10000),
          },
        },
      }),
      cache: "no-store",
    });

    if (!response.ok) {
      const text = await response.text();
      const errStatus = classifyPlacesError(response.status, text);
      return {
        status: errStatus,
        source: "text",
        message:
          errStatus === "quota_exceeded"
            ? "Đã chạm giới hạn lượt gọi Google Places. Bạn vẫn có thể thêm quán thủ công."
            : "Không thể tìm theo từ khóa trên Google Places lúc này. Hãy thử thêm quán thủ công.",
        results: [],
      };
    }

    const data = (await response.json()) as { places?: GooglePlaceRaw[] };
    const mapped = (data.places ?? [])
      .map(mapRawToExploreResult)
      .filter((x): x is ExplorePlaceResult => x !== null);

    return {
      status: "ok",
      source: "text",
      results: deduplicatePlacesById(mapped),
    };
  } catch {
    return {
      status: "error",
      source: "text",
      message: "Mất kết nối tới Google Places. Nhóm vẫn có thể thêm quán thủ công.",
      results: [],
    };
  }
}

export async function getPlaceDetailsBatch(
  googlePlaceIds: string[],
): Promise<Map<string, HydratedGoogleDetails>> {
  const uniqueIds = Array.from(new Set(googlePlaceIds.filter(Boolean)));
  const result = new Map<string, HydratedGoogleDetails>();

  if (uniqueIds.length === 0 || !hasGooglePlacesKey()) {
    return result;
  }

  const cache = getDetailsCache();
  const now = Date.now();
  const ramMissingIds: string[] = [];

  for (const id of uniqueIds) {
    const cached = cache.get(id);
    if (cached && cached.expiresAt > now) {
      result.set(id, cached.details);
    } else {
      ramMissingIds.push(id);
    }
  }

  if (ramMissingIds.length === 0) {
    return result;
  }

  const redisCachedValues = await redisMGetJson<HydratedGoogleDetails>(
    ramMissingIds.map(buildPlaceDetailCacheKey),
  );
  const missingIds: string[] = [];
  ramMissingIds.forEach((id, index) => {
    const hit = redisCachedValues[index];
    if (hit && hit.googlePlaceId && hit.name) {
      cache.set(id, { expiresAt: now + CACHE_TTL_MS, details: hit });
      result.set(id, hit);
    } else {
      missingIds.push(id);
    }
  });

  if (missingIds.length === 0) {
    return result;
  }

  const apiKey = process.env.GOOGLE_PLACES_API_KEY!;
  const fetchedForRedis: Array<{ key: string; value: HydratedGoogleDetails; ttlSeconds: number }> =
    [];
  await Promise.all(
    missingIds.map(async (placeId) => {
      try {
        const res = await fetch(
          `${PLACES_BASE_URL}/places/${encodeURIComponent(placeId)}?languageCode=vi&regionCode=VN`,
          {
            method: "GET",
            headers: {
              "X-Goog-Api-Key": apiKey,
              "X-Goog-FieldMask": DETAILS_FIELD_MASK,
            },
            cache: "no-store",
          },
        );
        if (!res.ok) return;
        const raw = (await res.json()) as GooglePlaceRaw;
        if (!raw.displayName?.text) return;

        const details: HydratedGoogleDetails = {
          googlePlaceId: placeId,
          name: raw.displayName.text,
          address: raw.formattedAddress ?? null,
          lat: raw.location?.latitude ?? null,
          lng: raw.location?.longitude ?? null,
          category: inferCategoryFromGoogleTypes(raw.primaryType, raw.types),
          attributions: normalizeAttributions(raw.attributions),
        };
        cache.set(placeId, { expiresAt: now + CACHE_TTL_MS, details });
        result.set(placeId, details);
        fetchedForRedis.push({
          key: buildPlaceDetailCacheKey(placeId),
          value: details,
          ttlSeconds: REDIS_DETAILS_TTL_SECONDS,
        });
      } catch {
        // Bỏ qua lỗi mạng tạm thời, giao diện sẽ hiển thị fallback an toàn với Place ID
      }
    }),
  );

  if (fetchedForRedis.length > 0) {
    await redisSetManyJson(fetchedForRedis);
  }

  return result;
}


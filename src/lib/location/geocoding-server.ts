import { redisGetJson, redisSetJson } from "@/lib/redis/client";
import { runInBackground } from "@/lib/server/background";

export interface ReverseGeocodeResult {
  label: string | null;
  lat: number;
  lng: number;
}

export interface LocationSearchItem {
  id: string;
  label: string;
  sublabel: string | null;
  lat: number;
  lng: number;
}

interface NominatimAddress {
  amenity?: string;
  shop?: string;
  building?: string;
  tourism?: string;
  leisure?: string;
  house_number?: string;
  road?: string;
  pedestrian?: string;
  quarter?: string;
  neighbourhood?: string;
  suburb?: string;
  village?: string;
  town?: string;
  city_district?: string;
  county?: string;
  city?: string;
  state?: string;
}

interface NominatimReversePayload {
  display_name?: string;
  name?: string;
  address?: NominatimAddress;
}

interface NominatimSearchEntry {
  place_id?: number | string;
  display_name?: string;
  name?: string;
  lat?: string;
  lon?: string;
  address?: NominatimAddress;
}

const NOMINATIM_USER_AGENT = "DiDauDay/1.0 (https://thiennhan.cv)";
const REVERSE_CACHE_TTL_SECONDS = 86_400;
const SEARCH_CACHE_TTL_SECONDS = 21_600;
const NOMINATIM_TIMEOUT_MS = 4_500;

function stripCountrySuffix(text: string): string {
  return text.replace(/,\s*(Việt Nam|Vietnam)\s*$/i, "").trim();
}

function pushUniquePart(parts: string[], candidate: string | null | undefined) {
  const clean = candidate?.trim();
  if (!clean) return;
  const lower = clean.toLowerCase();
  if (parts.some((p) => p.toLowerCase() === lower)) return;
  parts.push(clean);
}

export function formatVietnameseNominatimAddress(
  addr?: NominatimAddress,
  displayName?: string,
  primaryName?: string,
): string | null {
  if (addr) {
    const parts: string[] = [];
    const venue = primaryName || addr.amenity || addr.shop || addr.building || addr.tourism || addr.leisure;
    pushUniquePart(parts, venue);

    const road = addr.road || addr.pedestrian;
    if (road && addr.house_number) {
      pushUniquePart(parts, `${addr.house_number.trim()} ${road.trim()}`);
    } else if (road) {
      pushUniquePart(parts, road);
    }

    const area = addr.quarter || addr.neighbourhood || addr.suburb || addr.village || addr.town;
    pushUniquePart(parts, area);

    const district = addr.city_district || addr.county;
    pushUniquePart(parts, district);

    const city = addr.city || addr.state;
    if (parts.length < 3) {
      pushUniquePart(parts, city);
    }

    const joined = parts.slice(0, 4).join(", ").trim();
    if (joined) {
      return joined.slice(0, 150);
    }
  }

  const fallback = displayName ? stripCountrySuffix(displayName) : "";
  if (!fallback) return null;
  const compact = fallback
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 4)
    .join(", ");
  return (compact || fallback).slice(0, 150);
}

export async function reverseGeocodeCoords(
  lat: number,
  lng: number,
): Promise<ReverseGeocodeResult> {
  const cacheKey = `cache:geo:rev:v1:${lat.toFixed(4)},${lng.toFixed(4)}`;
  const cached = await redisGetJson<{ label: string }>(cacheKey);
  if (cached && typeof cached.label === "string" && cached.label.trim()) {
    return { label: cached.label.trim(), lat, lng };
  }

  try {
    const url = new URL("https://nominatim.openstreetmap.org/reverse");
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("lat", String(lat));
    url.searchParams.set("lon", String(lng));
    url.searchParams.set("accept-language", "vi");
    url.searchParams.set("addressdetails", "1");
    url.searchParams.set("zoom", "18");

    const res = await fetch(url.toString(), {
      headers: {
        "User-Agent": NOMINATIM_USER_AGENT,
        "Accept-Language": "vi,en;q=0.8",
      },
      signal: AbortSignal.timeout(NOMINATIM_TIMEOUT_MS),
      cache: "no-store",
    });

    if (!res.ok) {
      return { label: null, lat, lng };
    }

    const payload = (await res.json()) as NominatimReversePayload;
    const label = formatVietnameseNominatimAddress(
      payload.address,
      payload.display_name,
      payload.name,
    );

    if (label) {
      runInBackground(() => redisSetJson(cacheKey, { label }, REVERSE_CACHE_TTL_SECONDS));
    }
    return { label, lat, lng };
  } catch {
    return { label: null, lat, lng };
  }
}

export async function searchLocationQuery(query: string): Promise<LocationSearchItem[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const normalizedKey = trimmed.toLowerCase().replace(/\s+/g, " ");
  const cacheKey = `cache:geo:search:v1:${normalizedKey}`;
  const cached = await redisGetJson<LocationSearchItem[]>(cacheKey);
  if (Array.isArray(cached)) {
    return cached;
  }

  try {
    const url = new URL("https://nominatim.openstreetmap.org/search");
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("q", trimmed);
    url.searchParams.set("accept-language", "vi");
    url.searchParams.set("addressdetails", "1");
    url.searchParams.set("limit", "6");
    url.searchParams.set("viewbox", "102.1,23.4,109.5,8.4");

    const res = await fetch(url.toString(), {
      headers: {
        "User-Agent": NOMINATIM_USER_AGENT,
        "Accept-Language": "vi,en;q=0.8",
      },
      signal: AbortSignal.timeout(NOMINATIM_TIMEOUT_MS),
      cache: "no-store",
    });

    if (!res.ok) {
      return [];
    }

    const entries = (await res.json()) as NominatimSearchEntry[];
    if (!Array.isArray(entries)) return [];

    const seen = new Set<string>();
    const items: LocationSearchItem[] = [];

    for (const entry of entries) {
      const lat = Number(entry.lat);
      const lng = Number(entry.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

      const label =
        formatVietnameseNominatimAddress(entry.address, entry.display_name, entry.name) ||
        stripCountrySuffix(entry.display_name || "");
      if (!label) continue;

      const dedupeKey = `${label.toLowerCase()}:${lat.toFixed(4)}:${lng.toFixed(4)}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      const fullClean = entry.display_name ? stripCountrySuffix(entry.display_name) : null;
      const sublabel = fullClean && fullClean !== label ? fullClean.slice(0, 140) : null;

      items.push({
        id: String(entry.place_id ?? `${lat.toFixed(5)}-${lng.toFixed(5)}-${items.length}`),
        label,
        sublabel,
        lat,
        lng,
      });
    }

    if (items.length > 0) {
      runInBackground(() => redisSetJson(cacheKey, items, SEARCH_CACHE_TTL_SECONDS));
    }

    return items;
  } catch {
    return [];
  }
}


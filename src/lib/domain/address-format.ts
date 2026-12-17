export interface NominatimAddress {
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

export function stripCountrySuffix(text: string): string {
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


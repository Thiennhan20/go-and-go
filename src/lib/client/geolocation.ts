"use client";

import {
  formatAccuracyBadge,
  formatAccuracyWarning,
  type GeolocationFailureReason,
  type GeolocationOutcome,
  GPS_GOOD_ACCURACY_METERS,
  GPS_LOW_ACCURACY_WARN_METERS,
  type GpsSample,
  requestBestPosition,
} from "./geolocation-core";

export {
  formatAccuracyBadge,
  formatAccuracyWarning,
  type GeolocationFailureReason,
  type GeolocationOutcome,
  GPS_GOOD_ACCURACY_METERS,
  GPS_LOW_ACCURACY_WARN_METERS,
  type GpsSample,
};

export interface ClientLocationSearchItem {
  id: string;
  label: string;
  sublabel: string | null;
  lat: number;
  lng: number;
}

export async function requestCurrentPosition(
  options?: PositionOptions,
  signal?: AbortSignal,
): Promise<GeolocationOutcome> {
  if (typeof navigator === "undefined" || !navigator.geolocation) {
    return { ok: false, reason: "unsupported" };
  }

  return requestBestPosition(navigator.geolocation, {
    enableHighAccuracy: options?.enableHighAccuracy !== false,
    maxWaitMs: options?.timeout ?? 8000,
    signal,
  });
}

export async function checkGeolocationPermission(): Promise<
  "granted" | "prompt" | "denied" | "unknown"
> {
  if (typeof navigator === "undefined" || !navigator.permissions?.query) {
    return "unknown";
  }
  try {
    const status = await navigator.permissions.query({ name: "geolocation" });
    if (status.state === "granted" || status.state === "prompt" || status.state === "denied") {
      return status.state;
    }
    return "unknown";
  } catch {
    return "unknown";
  }
}

export function formatCoordsFallback(lat: number, lng: number): string {
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

export async function reverseGeocodeClient(
  lat: number,
  lng: number,
  signal?: AbortSignal,
): Promise<string | null> {
  try {
    const res = await fetch(
      `/api/location/reverse?lat=${encodeURIComponent(String(lat))}&lng=${encodeURIComponent(String(lng))}`,
      { cache: "no-store", signal },
    );
    if (!res.ok) return null;
    const json = (await res.json()) as { label?: string | null };
    return json.label?.trim() || null;
  } catch {
    return null;
  }
}

export async function searchLocationClient(
  query: string,
  signal?: AbortSignal,
): Promise<ClientLocationSearchItem[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];
  try {
    const res = await fetch(`/api/location/search?q=${encodeURIComponent(trimmed)}`, {
      cache: "no-store",
      signal,
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { items?: ClientLocationSearchItem[] };
    return Array.isArray(json.items) ? json.items : [];
  } catch {
    return [];
  }
}

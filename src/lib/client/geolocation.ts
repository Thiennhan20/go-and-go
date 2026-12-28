"use client";

export type GeolocationFailureReason = "unsupported" | "denied" | "unavailable" | "timeout";

export type GeolocationOutcome =
  | { ok: true; lat: number; lng: number; accuracy: number | null }
  | { ok: false; reason: GeolocationFailureReason };

export interface ClientLocationSearchItem {
  id: string;
  label: string;
  sublabel: string | null;
  lat: number;
  lng: number;
}

function getPositionOnce(
  options: PositionOptions,
): Promise<GeolocationOutcome> {
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        if (
          !Number.isFinite(lat) ||
          !Number.isFinite(lng) ||
          lat < -90 ||
          lat > 90 ||
          lng < -180 ||
          lng > 180
        ) {
          resolve({ ok: false, reason: "unavailable" });
          return;
        }
        resolve({
          ok: true,
          lat,
          lng,
          accuracy: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null,
        });
      },
      (err) => {
        const reason: GeolocationFailureReason =
          err.code === 1
            ? "denied"
            : err.code === 3
              ? "timeout"
              : "unavailable";
        resolve({ ok: false, reason });
      },
      options,
    );
  });
}

export async function requestCurrentPosition(
  options?: PositionOptions,
): Promise<GeolocationOutcome> {
  if (typeof navigator === "undefined" || !navigator.geolocation) {
    return { ok: false, reason: "unsupported" };
  }

  if (options && options.enableHighAccuracy === false) {
    return getPositionOnce(options);
  }

  const highAccuracyAttempt = await getPositionOnce({
    enableHighAccuracy: true,
    timeout: 8000,
    maximumAge: 30_000,
    ...options,
  });

  if (highAccuracyAttempt.ok || highAccuracyAttempt.reason === "denied") {
    return highAccuracyAttempt;
  }

  return getPositionOnce({
    enableHighAccuracy: false,
    timeout: 6000,
    maximumAge: 120_000,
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

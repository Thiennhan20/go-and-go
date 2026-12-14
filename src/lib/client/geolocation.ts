"use client";

export type GeolocationOutcome =
  | { ok: true; lat: number; lng: number }
  | { ok: false; reason: "unsupported" | "error" };

export function requestCurrentPosition(
  options: PositionOptions = { enableHighAccuracy: false, timeout: 6000, maximumAge: 60_000 },
): Promise<GeolocationOutcome> {
  if (typeof navigator === "undefined" || !navigator.geolocation) {
    return Promise.resolve({ ok: false, reason: "unsupported" });
  }

  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          ok: true,
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
      },
      () => {
        resolve({ ok: false, reason: "error" });
      },
      options,
    );
  });
}


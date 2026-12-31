export type GeolocationFailureReason = "unsupported" | "denied" | "unavailable" | "timeout";

export interface GpsSample {
  ok: true;
  lat: number;
  lng: number;
  accuracy: number | null;
}

export type GeolocationOutcome =
  | GpsSample
  | { ok: false; reason: GeolocationFailureReason };

export interface GeolocationLike {
  getCurrentPosition(
    successCallback: PositionCallback,
    errorCallback?: PositionErrorCallback | null,
    options?: PositionOptions,
  ): void;
  watchPosition?(
    successCallback: PositionCallback,
    errorCallback?: PositionErrorCallback | null,
    options?: PositionOptions,
  ): number;
  clearWatch?(watchId: number): void;
}

export interface RequestBestPositionOptions {
  enableHighAccuracy?: boolean;
  settleMs?: number;
  maxWaitMs?: number;
  fallbackTimeoutMs?: number;
  goodAccuracyMeters?: number;
  signal?: AbortSignal;
}

export const GPS_GOOD_ACCURACY_METERS = 25;
export const GPS_LOW_ACCURACY_WARN_METERS = 100;

export function isValidCoords(lat: unknown, lng: unknown): boolean {
  if (typeof lat !== "number" || typeof lng !== "number") return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  return lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

export function pickMoreAccuratePosition(
  best: GpsSample | null,
  candidate: GpsSample,
): GpsSample {
  if (!best) return candidate;
  if (candidate.accuracy === null) return best;
  if (best.accuracy === null) return candidate;
  return candidate.accuracy < best.accuracy ? candidate : best;
}

function formatDistanceMeters(meters: number): string {
  const safe = Math.max(0, Math.round(meters));
  if (safe >= 1000) {
    return `${(safe / 1000).toFixed(1)} km`;
  }
  return `${safe}m`;
}

export function formatAccuracyBadge(accuracy: number | null): string | null {
  if (accuracy === null || !Number.isFinite(accuracy) || accuracy <= 0) return null;
  return `±${formatDistanceMeters(accuracy)}`;
}

export function formatAccuracyWarning(accuracy: number | null): string | null {
  if (
    accuracy === null ||
    !Number.isFinite(accuracy) ||
    accuracy <= GPS_LOW_ACCURACY_WARN_METERS
  ) {
    return null;
  }
  return `Độ chính xác GPS thấp (~${formatDistanceMeters(accuracy)}). Nếu thấy lệch, bạn hãy kéo ghim trên bản đồ cho đúng.`;
}

function mapPositionErrorReason(code: number): GeolocationFailureReason {
  return code === 1 ? "denied" : code === 3 ? "timeout" : "unavailable";
}

function toSample(pos: GeolocationPosition): GpsSample | null {
  const lat = pos.coords.latitude;
  const lng = pos.coords.longitude;
  if (!isValidCoords(lat, lng)) return null;
  const rawAcc = pos.coords.accuracy;
  const accuracy = Number.isFinite(rawAcc) && rawAcc >= 0 ? rawAcc : null;
  return { ok: true, lat, lng, accuracy };
}

function getPositionOnce(
  geo: GeolocationLike,
  options: PositionOptions,
  signal?: AbortSignal,
): Promise<GeolocationOutcome> {
  if (signal?.aborted) {
    return Promise.resolve({ ok: false, reason: "unavailable" });
  }
  return new Promise((resolve) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      resolve({ ok: false, reason: "unavailable" });
    };
    signal?.addEventListener("abort", onAbort, { once: true });

    geo.getCurrentPosition(
      (pos) => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener("abort", onAbort);
        const sample = toSample(pos);
        resolve(sample ?? { ok: false, reason: "unavailable" });
      },
      (err) => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener("abort", onAbort);
        resolve({ ok: false, reason: mapPositionErrorReason(err.code) });
      },
      options,
    );
  });
}

export async function requestBestPosition(
  geo: GeolocationLike | null | undefined,
  options: RequestBestPositionOptions = {},
): Promise<GeolocationOutcome> {
  if (!geo) {
    return { ok: false, reason: "unsupported" };
  }

  const {
    enableHighAccuracy = true,
    settleMs = 3500,
    maxWaitMs = 8000,
    fallbackTimeoutMs = 5000,
    goodAccuracyMeters = GPS_GOOD_ACCURACY_METERS,
    signal,
  } = options;

  if (signal?.aborted) {
    return { ok: false, reason: "unavailable" };
  }

  if (!enableHighAccuracy) {
    return getPositionOnce(
      geo,
      { enableHighAccuracy: false, timeout: fallbackTimeoutMs, maximumAge: 0 },
      signal,
    );
  }

  if (typeof geo.watchPosition !== "function" || typeof geo.clearWatch !== "function") {
    const attempt = await getPositionOnce(
      geo,
      { enableHighAccuracy: true, timeout: maxWaitMs, maximumAge: 0 },
      signal,
    );
    if (attempt.ok || attempt.reason === "denied" || signal?.aborted) {
      return attempt;
    }
    return getPositionOnce(
      geo,
      { enableHighAccuracy: false, timeout: fallbackTimeoutMs, maximumAge: 0 },
      signal,
    );
  }

  const watchResult = await new Promise<GeolocationOutcome>((resolve) => {
    let settled = false;
    let watchId: number | null = null;
    let settleTimer: ReturnType<typeof setTimeout> | null = null;
    let maxTimer: ReturnType<typeof setTimeout> | null = null;
    let best: GpsSample | null = null;

    const cleanup = () => {
      if (settleTimer !== null) {
        clearTimeout(settleTimer);
        settleTimer = null;
      }
      if (maxTimer !== null) {
        clearTimeout(maxTimer);
        maxTimer = null;
      }
      if (watchId !== null) {
        try {
          geo.clearWatch!(watchId);
        } catch {
          // Bỏ qua nếu trình duyệt đã thu hồi watchId
        }
        watchId = null;
      }
      signal?.removeEventListener("abort", onAbort);
    };

    const finish = (outcome: GeolocationOutcome) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(outcome);
    };

    const onAbort = () => finish({ ok: false, reason: "unavailable" });
    signal?.addEventListener("abort", onAbort, { once: true });

    maxTimer = setTimeout(() => {
      if (best) {
        finish(best);
      } else {
        finish({ ok: false, reason: "timeout" });
      }
    }, maxWaitMs);

    try {
      watchId = geo.watchPosition!(
        (pos) => {
          if (settled) return;
          const sample = toSample(pos);
          if (!sample) return;
          best = pickMoreAccuratePosition(best, sample);
          if (sample.accuracy !== null && sample.accuracy <= goodAccuracyMeters) {
            finish(sample);
            return;
          }
          if (settleTimer === null) {
            settleTimer = setTimeout(() => {
              if (best) {
                finish(best);
              }
            }, settleMs);
          }
        },
        (err) => {
          if (settled) return;
          const reason = mapPositionErrorReason(err.code);
          if (reason === "denied") {
            finish({ ok: false, reason: "denied" });
          } else if (best) {
            finish(best);
          } else {
            finish({ ok: false, reason });
          }
        },
        {
          enableHighAccuracy: true,
          maximumAge: 0,
          timeout: maxWaitMs,
        },
      );
    } catch {
      finish({ ok: false, reason: "unavailable" });
    }
  });

  if (watchResult.ok || watchResult.reason === "denied" || signal?.aborted) {
    return watchResult;
  }

  return getPositionOnce(
    geo,
    { enableHighAccuracy: false, timeout: fallbackTimeoutMs, maximumAge: 0 },
    signal,
  );
}


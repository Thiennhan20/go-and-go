"use client";

import { Sparkles, X } from "lucide-react";
import { useEffect, useState } from "react";
import { getReadableTextOnHex } from "@/lib/seasonal/color";
import {
  buildSeasonalBannerEventKey,
  SEASONAL_BANNER_DISMISSED_COOKIE,
  type ActiveSeasonalPayload,
} from "@/lib/seasonal/schema";
import { useTheme } from "./ThemeProvider";

function readDismissedCookie(): string | null {
  if (typeof document === "undefined") return null;
  try {
    const prefix = `${SEASONAL_BANNER_DISMISSED_COOKIE}=`;
    const parts = document.cookie.split(";");
    for (const part of parts) {
      const trimmed = part.trim();
      if (trimmed.startsWith(prefix)) {
        return decodeURIComponent(trimmed.slice(prefix.length));
      }
    }
  } catch {
    // Ignore cookie access restrictions
  }
  return null;
}

export function SeasonalBanner({
  initialSeasonal,
  initialDismissed = false,
}: {
  initialSeasonal?: ActiveSeasonalPayload | null;
  initialDismissed?: boolean;
} = {}) {
  const { seasonal, seasonalResolved, mode } = useTheme();
  const initialEventKey = initialSeasonal?.active
    ? buildSeasonalBannerEventKey(initialSeasonal.eventId, initialSeasonal.revisionId)
    : null;
  const [dismissedKey, setDismissedKey] = useState<string | null>(
    initialDismissed && initialEventKey ? initialEventKey : null,
  );
  const [bannerImgFailed, setBannerImgFailed] = useState(false);

  const activeSeasonal = seasonalResolved
    ? seasonal
    : (seasonal ?? (initialSeasonal?.active && initialSeasonal.config ? initialSeasonal : null));

  const eventKey = activeSeasonal?.active
    ? buildSeasonalBannerEventKey(activeSeasonal.eventId, activeSeasonal.revisionId)
    : null;

  useEffect(() => {
    setBannerImgFailed(false);
  }, [activeSeasonal?.bannerUrl]);

  useEffect(() => {
    if (!eventKey) return;
    const saved = readDismissedCookie();
    if (saved === eventKey) {
      setDismissedKey(eventKey);
    } else if (!initialDismissed || initialEventKey !== eventKey) {
      setDismissedKey(null);
    }
  }, [eventKey, initialDismissed, initialEventKey]);

  if (!activeSeasonal?.active || !activeSeasonal.config || !eventKey || dismissedKey === eventKey) {
    return null;
  }

  const { config, bannerUrl } = activeSeasonal;
  const accent = mode === "dark" ? config.accentDark : config.accentLight;
  const badgeInk = getReadableTextOnHex(accent);

  function handleDismiss() {
    setDismissedKey(eventKey);
    try {
      if (eventKey) {
        const secure = window.location.protocol === "https:" ? "; secure" : "";
        document.cookie = `${SEASONAL_BANNER_DISMISSED_COOKIE}=${encodeURIComponent(eventKey)}; path=/; max-age=86400; samesite=lax${secure}`;
      }
    } catch {
      // Ignore cookie write restrictions
    }
  }

  return (
    <section
      aria-label={`Không khí ${activeSeasonal.name || config.badge}`}
      className="relative overflow-hidden rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)]"
    >
      {bannerUrl && !bannerImgFailed ? (
        <div className="relative min-h-[126px] sm:min-h-[144px] flex items-end">
          <img
            src={bannerUrl}
            alt={config.title}
            decoding="async"
            fetchPriority="high"
            onError={() => setBannerImgFailed(true)}
            className="absolute inset-0 h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-black/75 via-black/45 to-black/15" />
          <div className="relative z-10 flex w-full items-start justify-between gap-3 p-4 sm:p-5 text-white">
            <div className="max-w-xl space-y-1">
              <span
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                style={{ backgroundColor: accent, color: badgeInk }}
              >
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                {config.badge}
              </span>
              <h2 className="text-lg font-bold tracking-[-0.01em] sm:text-xl drop-shadow-xs">
                {config.title}
              </h2>
              <p className="text-xs leading-relaxed text-white/90 sm:text-sm">
                {config.subtitle}
              </p>
            </div>
            <button
              type="button"
              onClick={handleDismiss}
              aria-label="Ẩn banner dịp lễ"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-black/35 text-white/90 hover:bg-black/55"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : (
        <div
          className="flex items-start justify-between gap-3 p-4 sm:p-5"
          style={{
            background: `linear-gradient(110deg, ${config.garlandColors[0]}14 0%, ${config.garlandColors[1]}10 55%, ${config.garlandColors[2]}14 100%)`,
          }}
        >
          <div className="max-w-xl space-y-1">
            <span
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
              style={{ backgroundColor: accent, color: badgeInk }}
            >
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              {config.badge}
            </span>
            <h2 className="text-base font-bold text-[var(--ink-primary)] sm:text-lg">
              {config.title}
            </h2>
            <p className="text-xs leading-relaxed text-[var(--ink-secondary)] sm:text-sm">
              {config.subtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Ẩn thông điệp dịp lễ"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </section>
  );
}


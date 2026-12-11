"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getSeasonDefinition, type SeasonThemeId } from "@/lib/theme/seasonal";

interface SeasonalSplashProps {
  initialSeason: SeasonThemeId;
}

export function SeasonalSplash({ initialSeason }: SeasonalSplashProps) {
  const [dismissed, setDismissed] = useState(false);
  const [fadingOut, setFadingOut] = useState(false);

  const fadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const finishSplash = useCallback(() => {
    try {
      document.documentElement.dataset.splash = "done";
    } catch {
      // Ignore DOM access issues
    }
    setDismissed(true);
    setFadingOut(false);
  }, []);

  const dismiss = useCallback(() => {
    if (fadeTimerRef.current) clearTimeout(fadeTimerRef.current);
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    setFadingOut(true);
    hideTimerRef.current = setTimeout(finishSplash, 280);
  }, [finishSplash]);

  useEffect(() => {
    if (initialSeason === "none") return;

    try {
      if (document.documentElement.dataset.splash === "done") {
        setDismissed(true);
        return;
      }
      sessionStorage.setItem(`go-and-go-splash-seen:${initialSeason}`, "1");
    } catch {
      // Nếu trình duyệt chặn sessionStorage thì chỉ hiện 1 lần khi mount
    }

    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const targetMs = reducedMotion ? 900 : 2000;
    const minVisibleMs = reducedMotion ? 600 : 700;
    const elapsed = typeof performance !== "undefined" ? performance.now() : 0;
    const waitMs = Math.max(minVisibleMs, Math.round(targetMs - elapsed));

    fadeTimerRef.current = setTimeout(() => {
      setFadingOut(true);
      hideTimerRef.current = setTimeout(finishSplash, 280);
    }, waitMs);

    return () => {
      if (fadeTimerRef.current) clearTimeout(fadeTimerRef.current);
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    };
  }, [initialSeason, finishSplash]);

  if (initialSeason === "none" || dismissed) {
    return null;
  }

  const seasonMeta = getSeasonDefinition(initialSeason);

  return (
    <div
      role="dialog"
      aria-label={`Chào mừng ${seasonMeta.name}`}
      onClick={dismiss}
      className={`seasonal-splash-root fixed inset-0 z-[70] flex flex-col items-center justify-center bg-[var(--bg-paper)] px-6 text-center text-[var(--ink-primary)] transition-opacity duration-300 ${
        fadingOut ? "pointer-events-none opacity-0" : "opacity-100"
      }`}
    >
      <div className="seasonal-garland-bar absolute left-0 right-0 top-0" />

      <div className="relative mx-auto flex max-w-xs flex-col items-center">
        <div className="mb-4 flex h-24 w-24 items-center justify-center rounded-3xl border border-[var(--border-paper)] bg-[var(--bg-surface)] shadow-lg">
          <svg viewBox="0 0 80 80" className="h-16 w-16" aria-hidden="true">
            {/* Ngôi sao Giáng Sinh */}
            <path
              d="M40 7l3.2 7.2 7.8.8-5.8 5.2 1.6 7.7L40 24l-6.8 3.9 1.6-7.7-5.8-5.2 7.8-.8z"
              fill="var(--season-gold)"
            />
            {/* Cây thông tối giản */}
            <path d="M40 25L20 49h12l-7 12h30l-7-12h12z" fill="var(--status-finalized)" />
            {/* Trái châu đỏ */}
            <circle cx="35" cy="43" r="3" fill="var(--accent-brick)" />
            <circle cx="46" cy="52" r="3.2" fill="var(--accent-brick)" />
            <circle cx="34" cy="55" r="2.5" fill="var(--season-gold)" />
            {/* Gốc cây */}
            <rect x="36" y="61" width="8" height="8" rx="2" fill="var(--ink-secondary)" />
          </svg>
        </div>

        <span className="inline-flex items-center rounded-full border border-[var(--accent-brick)]/30 bg-[var(--accent-brick-soft)] px-3 py-1 text-xs font-bold text-[var(--accent-brick)]">
          {seasonMeta.splashBadge}
        </span>

        <h2 className="mt-3 text-2xl font-bold tracking-[-0.02em] text-[var(--ink-primary)]">
          {seasonMeta.splashTitle}
        </h2>
        <p className="mt-1 text-sm text-[var(--ink-secondary)]">{seasonMeta.splashSubtitle}</p>

        <div className="mt-5 h-1 w-40 overflow-hidden rounded-full bg-[var(--bg-subtle)]">
          <div className="seasonal-splash-bar h-full w-full bg-[var(--accent-brick)]" />
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            dismiss();
          }}
          className="mt-5 min-h-9 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-xs font-semibold text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
        >
          Bỏ qua
        </button>
      </div>
    </div>
  );
}

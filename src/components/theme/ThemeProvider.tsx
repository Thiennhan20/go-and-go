"use client";

import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  isCachedSeasonalPayloadFresh,
  type ActiveSeasonalPayload,
} from "@/lib/seasonal/schema";
import { THEME_STORAGE_KEY, type ColorMode } from "@/lib/theme/seasonal";
import { SeasonalFullPageLoading } from "./SeasonalFullPageLoading";
import { SeasonalOverlay } from "./SeasonalOverlay";

type SplashPhase = "idle" | "showing" | "fading" | "hidden";

interface ThemeContextValue {
  mode: ColorMode;
  toggleMode: () => void;
  mounted: boolean;
  seasonal: ActiveSeasonalPayload | null;
  seasonalResolved: boolean;
  splashActive: boolean;
  registerRouteLoading: () => () => void;
  refreshSeasonal: (options?: { force?: boolean }) => Promise<void>;
  hydrateSeasonalFromServer: (payload: ActiveSeasonalPayload) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

const SEASONAL_CACHE_STORAGE_KEY = "go-and-go-seasonal-cache:v1";
const SEASONAL_CLIENT_CACHE_MAX_AGE_MS = 10 * 60_000;
const SPLASH_SESSION_KEY = "go-and-go-splash:v1";
const INITIAL_SPLASH_HOLD_MS = 950;
const ROUTE_SPLASH_HOLD_MS = 650;
const SPLASH_FADE_MS = 250;

function readClientSeasonalCache():
  | { hit: true; payload: ActiveSeasonalPayload }
  | { hit: false } {
  try {
    const raw = localStorage.getItem(SEASONAL_CACHE_STORAGE_KEY);
    if (!raw) return { hit: false };
    const parsed = JSON.parse(raw) as {
      savedAt?: number;
      payload?: ActiveSeasonalPayload;
    };
    if (
      !parsed ||
      typeof parsed.savedAt !== "number" ||
      !parsed.payload ||
      typeof parsed.payload !== "object"
    ) {
      return { hit: false };
    }
    if (Date.now() - parsed.savedAt >= SEASONAL_CLIENT_CACHE_MAX_AGE_MS) {
      return { hit: false };
    }
    if (!isCachedSeasonalPayloadFresh(parsed.payload, new Date())) {
      return { hit: false };
    }
    return { hit: true, payload: parsed.payload };
  } catch {
    return { hit: false };
  }
}

function writeClientSeasonalCache(payload: ActiveSeasonalPayload): void {
  try {
    localStorage.setItem(
      SEASONAL_CACHE_STORAGE_KEY,
      JSON.stringify({ savedAt: Date.now(), payload }),
    );
  } catch {
    // Ignore storage access restrictions
  }
}

function normalizeActiveSeasonal(
  payload: ActiveSeasonalPayload | null | undefined,
): ActiveSeasonalPayload | null {
  return payload?.active && payload.config ? payload : null;
}

function resolveThemeColorMeta(mode: ColorMode): string {
  return mode === "dark" ? "#171311" : "#FAF6EE";
}

function applyDomTheme(mode: ColorMode) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.theme = mode;
  root.style.colorScheme = mode;

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute("content", resolveThemeColorMeta(mode));
  }
}

function clearHtmlSplashFlag() {
  if (typeof document !== "undefined") {
    document.documentElement.removeAttribute("data-splash");
  }
}

export function ThemeProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const isAdminRoute = Boolean(
    pathname && (pathname === "/admin" || pathname.startsWith("/admin/")),
  );
  const [mounted, setMounted] = useState(false);
  const [mode, setMode] = useState<ColorMode>("light");
  const [seasonal, setSeasonal] = useState<ActiveSeasonalPayload | null>(null);
  const [seasonalResolved, setSeasonalResolved] = useState(false);
  const [splashPhase, setSplashPhase] = useState<SplashPhase>("idle");

  const serverHydratedRef = useRef(false);
  const isAdminRouteRef = useRef(isAdminRoute);
  const splashPhaseRef = useRef<SplashPhase>("idle");
  const holdDoneRef = useRef(true);
  const routeLoadingCountRef = useRef(0);
  const holdTimerRef = useRef<number | null>(null);
  const fadeTimerRef = useRef<number | null>(null);

  isAdminRouteRef.current = isAdminRoute;

  const setPhase = useCallback((next: SplashPhase) => {
    splashPhaseRef.current = next;
    setSplashPhase(next);
  }, []);

  const clearSplashTimers = useCallback(() => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (fadeTimerRef.current !== null) {
      window.clearTimeout(fadeTimerRef.current);
      fadeTimerRef.current = null;
    }
  }, []);

  const beginFadeOut = useCallback(() => {
    if (splashPhaseRef.current !== "showing") return;
    clearSplashTimers();
    setPhase("fading");
    fadeTimerRef.current = window.setTimeout(() => {
      fadeTimerRef.current = null;
      clearHtmlSplashFlag();
      setPhase("hidden");
    }, SPLASH_FADE_MS);
  }, [clearSplashTimers, setPhase]);

  const tryFinishSplash = useCallback(() => {
    if (
      splashPhaseRef.current === "showing" &&
      holdDoneRef.current &&
      routeLoadingCountRef.current === 0
    ) {
      beginFadeOut();
    }
  }, [beginFadeOut]);

  const startSplashHold = useCallback(
    (holdMs: number) => {
      clearSplashTimers();
      holdDoneRef.current = false;
      setPhase("showing");
      holdTimerRef.current = window.setTimeout(() => {
        holdTimerRef.current = null;
        holdDoneRef.current = true;
        tryFinishSplash();
      }, holdMs);
    },
    [clearSplashTimers, setPhase, tryFinishSplash],
  );

  const dismissSplash = useCallback(() => {
    if (splashPhaseRef.current === "showing") {
      holdDoneRef.current = true;
      beginFadeOut();
    }
  }, [beginFadeOut]);

  const registerRouteLoading = useCallback(() => {
    routeLoadingCountRef.current += 1;
    if (!isAdminRouteRef.current) {
      let reducedMotion = false;
      try {
        reducedMotion = Boolean(
          window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
        );
      } catch {
        reducedMotion = false;
      }
      if (!reducedMotion && splashPhaseRef.current !== "showing") {
        startSplashHold(ROUTE_SPLASH_HOLD_MS);
      }
    }

    let released = false;
    return () => {
      if (released) return;
      released = true;
      routeLoadingCountRef.current = Math.max(0, routeLoadingCountRef.current - 1);
      tryFinishSplash();
    };
  }, [startSplashHold, tryFinishSplash]);

  const hydrateSeasonalFromServer = useCallback((payload: ActiveSeasonalPayload) => {
    serverHydratedRef.current = true;
    setSeasonal(normalizeActiveSeasonal(payload));
    setSeasonalResolved(true);
    writeClientSeasonalCache(payload);
  }, []);

  const refreshSeasonal = useCallback(async (options?: { force?: boolean }) => {
    try {
      const res = await fetch(
        "/api/seasonal/active",
        options?.force ? { cache: "no-store" } : undefined,
      );
      if (!res.ok) return;
      const data = (await res.json()) as ActiveSeasonalPayload;
      if (!options?.force && serverHydratedRef.current) return;
      setSeasonal(normalizeActiveSeasonal(data));
      setSeasonalResolved(true);
      writeClientSeasonalCache(data);
    } catch {
      // Giữ trạng thái sạch mặc định nếu lỗi mạng
    }
  }, []);

  useEffect(() => {
    let initialMode: ColorMode = "light";
    try {
      const domTheme = document.documentElement.dataset.theme;
      const storedTheme = localStorage.getItem(THEME_STORAGE_KEY);
      if (domTheme === "dark" || domTheme === "light") {
        initialMode = domTheme;
      } else if (storedTheme === "dark" || storedTheme === "light") {
        initialMode = storedTheme;
      } else if (window.matchMedia?.("(prefers-color-scheme: dark)").matches) {
        initialMode = "dark";
      }
    } catch {
      // Ignore storage access restrictions
    }

    setMode(initialMode);
    setMounted(true);

    if (isAdminRouteRef.current) {
      clearHtmlSplashFlag();
      setPhase("hidden");
    } else if (document.documentElement.dataset.splash === "1") {
      try {
        sessionStorage.setItem(SPLASH_SESSION_KEY, "1");
      } catch {
        // Ignore storage restrictions
      }
      startSplashHold(INITIAL_SPLASH_HOLD_MS);
    } else {
      setPhase("hidden");
    }

    let fallbackFetchTimer: number | null = null;
    if (!serverHydratedRef.current) {
      const cached = readClientSeasonalCache();
      if (cached.hit) {
        setSeasonal(normalizeActiveSeasonal(cached.payload));
        setSeasonalResolved(true);
      } else {
        fallbackFetchTimer = window.setTimeout(() => {
          fallbackFetchTimer = null;
          if (!serverHydratedRef.current) {
            void refreshSeasonal({ force: false });
          }
        }, 50);
      }
    }

    const handleSeasonalUpdated = () => {
      void refreshSeasonal({ force: true });
    };
    window.addEventListener("go-and-go:seasonal-updated", handleSeasonalUpdated);
    return () => {
      if (fallbackFetchTimer !== null) {
        window.clearTimeout(fallbackFetchTimer);
      }
      clearSplashTimers();
      window.removeEventListener("go-and-go:seasonal-updated", handleSeasonalUpdated);
    };
  }, [clearSplashTimers, refreshSeasonal, setPhase, startSplashHold]);

  useEffect(() => {
    if (!isAdminRoute) return;
    clearSplashTimers();
    clearHtmlSplashFlag();
    if (splashPhaseRef.current !== "hidden") {
      setPhase("hidden");
    }
  }, [isAdminRoute, clearSplashTimers, setPhase]);

  useEffect(() => {
    if (splashPhase !== "showing") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") dismissSplash();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [splashPhase, dismissSplash]);

  useEffect(() => {
    if (!mounted) return;
    applyDomTheme(mode);
  }, [mounted, mode]);

  const toggleMode = useCallback(() => {
    setMode((prev) => {
      const next: ColorMode = prev === "dark" ? "light" : "dark";
      try {
        localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const splashActive = !isAdminRoute && (splashPhase === "showing" || splashPhase === "fading");

  const contextValue = useMemo<ThemeContextValue>(
    () => ({
      mode,
      toggleMode,
      mounted,
      seasonal,
      seasonalResolved,
      splashActive,
      registerRouteLoading,
      refreshSeasonal,
      hydrateSeasonalFromServer,
    }),
    [
      mode,
      toggleMode,
      mounted,
      seasonal,
      seasonalResolved,
      splashActive,
      registerRouteLoading,
      refreshSeasonal,
      hydrateSeasonalFromServer,
    ],
  );

  return (
    <ThemeContext.Provider value={contextValue}>
      {!isAdminRoute && (
        <>
          {splashPhase !== "showing" && (
            <SeasonalOverlay
              config={seasonal?.active ? seasonal.config : null}
              seed={seasonal?.revisionId ?? seasonal?.eventId ?? "seasonal"}
              mode={mode}
            />
          )}
          {(!mounted || splashPhase !== "hidden") && (
            <SeasonalFullPageLoading
              overlay
              fadingOut={splashPhase === "fading"}
              onSkip={dismissSplash}
              dataActive={splashPhase === "showing" || splashPhase === "fading"}
              className="app-splash-layer"
            />
          )}
        </>
      )}
      {children}
    </ThemeContext.Provider>
  );
}

function serializeSeasonalKey(payload: ActiveSeasonalPayload): string {
  return [
    payload.active ? "1" : "0",
    payload.eventId ?? "",
    payload.revisionId ?? "",
    payload.bannerUrl ?? "",
    payload.isPinned ? "1" : "0",
  ].join("|");
}

export function SeasonalHydrator({
  initialSeasonal,
}: {
  initialSeasonal: ActiveSeasonalPayload | null | undefined;
}) {
  const ctx = useContext(ThemeContext);
  const hydrateSeasonalFromServer = ctx?.hydrateSeasonalFromServer;
  const prevKeyRef = useRef<string | null>(null);
  const nextKey = initialSeasonal ? serializeSeasonalKey(initialSeasonal) : null;

  useEffect(() => {
    if (!initialSeasonal || !hydrateSeasonalFromServer || nextKey === null) return;
    if (prevKeyRef.current === nextKey) return;
    prevKeyRef.current = nextKey;
    hydrateSeasonalFromServer(initialSeasonal);
  }, [initialSeasonal, nextKey, hydrateSeasonalFromServer]);

  return null;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error("useTheme phải được dùng bên trong ThemeProvider.");
  }
  return ctx;
}

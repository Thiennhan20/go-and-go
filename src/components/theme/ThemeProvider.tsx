"use client";

import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  isCachedSeasonalPayloadFresh,
  type ActiveSeasonalPayload,
} from "@/lib/seasonal/schema";
import { THEME_STORAGE_KEY, type ColorMode } from "@/lib/theme/seasonal";
import { SeasonalOverlay } from "./SeasonalOverlay";
import { SeasonalWelcomeCurtain } from "./SeasonalWelcomeCurtain";

interface ThemeContextValue {
  mode: ColorMode;
  toggleMode: () => void;
  mounted: boolean;
  seasonal: ActiveSeasonalPayload | null;
  seasonalResolved: boolean;
  refreshSeasonal: (options?: { force?: boolean }) => Promise<void>;
  hydrateSeasonalFromServer: (payload: ActiveSeasonalPayload) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

const SEASONAL_CACHE_STORAGE_KEY = "go-and-go-seasonal-cache:v1";
const SEASONAL_CLIENT_CACHE_MAX_AGE_MS = 10 * 60_000;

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
  const [curtainActive, setCurtainActive] = useState(false);
  const serverHydratedRef = useRef(false);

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
        }, 120);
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
      window.removeEventListener("go-and-go:seasonal-updated", handleSeasonalUpdated);
    };
  }, [refreshSeasonal]);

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

  const contextValue = useMemo<ThemeContextValue>(
    () => ({
      mode,
      toggleMode,
      mounted,
      seasonal,
      seasonalResolved,
      refreshSeasonal,
      hydrateSeasonalFromServer,
    }),
    [mode, toggleMode, mounted, seasonal, seasonalResolved, refreshSeasonal, hydrateSeasonalFromServer],
  );

  return (
    <ThemeContext.Provider value={contextValue}>
      {!isAdminRoute && (
        <>
          {!curtainActive && (
            <SeasonalOverlay
              config={seasonal?.active ? seasonal.config : null}
              seed={seasonal?.revisionId ?? seasonal?.eventId ?? "seasonal"}
              mode={mode}
            />
          )}
          <SeasonalWelcomeCurtain onActiveChange={setCurtainActive} />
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

"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import {
  THEME_STORAGE_KEY,
  type ColorMode,
  type SeasonThemeId,
} from "@/lib/theme/seasonal";

interface ThemeContextValue {
  mode: ColorMode;
  toggleMode: () => void;
  mounted: boolean;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function resolveThemeColorMeta(mode: ColorMode, season: SeasonThemeId): string {
  if (season === "christmas") {
    return mode === "dark" ? "#11161C" : "#F7F5F0";
  }
  return mode === "dark" ? "#171311" : "#FAF6EE";
}

function applyDomTheme(mode: ColorMode, season: SeasonThemeId) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.theme = mode;
  root.style.colorScheme = mode;

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute("content", resolveThemeColorMeta(mode, season));
  }
}

export function ThemeProvider({
  initialSeason,
  children,
}: {
  initialSeason: SeasonThemeId;
  children: React.ReactNode;
}) {
  const [mounted, setMounted] = useState(false);
  const [mode, setMode] = useState<ColorMode>("light");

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
  }, []);

  useEffect(() => {
    if (!mounted) return;
    applyDomTheme(mode, initialSeason);
  }, [mounted, mode, initialSeason]);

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

  return (
    <ThemeContext.Provider
      value={{
        mode,
        toggleMode,
        mounted,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error("useTheme phải được dùng bên trong ThemeProvider.");
  }
  return ctx;
}


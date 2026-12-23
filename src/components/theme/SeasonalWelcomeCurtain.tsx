"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { buildSeasonalBannerEventKey } from "@/lib/seasonal/schema";
import { SeasonalFullPageLoading } from "./SeasonalFullPageLoading";
import { useTheme } from "./ThemeProvider";

const WELCOME_SESSION_KEY = "go-and-go-seasonal-welcome:v1";
const WELCOME_SHOW_MS = 500;
const WELCOME_FADE_MS = 220;
const WELCOME_MAX_LATE_START_MS = 500;

interface SeasonalWelcomeCurtainProps {
  onActiveChange?: (active: boolean) => void;
}

export function SeasonalWelcomeCurtain({ onActiveChange }: SeasonalWelcomeCurtainProps) {
  const { seasonal, mounted } = useTheme();
  const [visible, setVisible] = useState(false);
  const [fadingOut, setFadingOut] = useState(false);
  const mountTimeRef = useRef<number>(Date.now());
  const handledKeyRef = useRef<string | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const unmountTimerRef = useRef<number | null>(null);
  const onActiveChangeRef = useRef(onActiveChange);
  onActiveChangeRef.current = onActiveChange;

  const dismiss = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    setFadingOut(true);
    if (unmountTimerRef.current !== null) {
      window.clearTimeout(unmountTimerRef.current);
    }
    unmountTimerRef.current = window.setTimeout(() => {
      setVisible(false);
      onActiveChangeRef.current?.(false);
      unmountTimerRef.current = null;
    }, WELCOME_FADE_MS);
  }, []);

  useEffect(() => {
    if (!mounted || !seasonal?.active || !seasonal.config) return;
    const eventKey = buildSeasonalBannerEventKey(seasonal.eventId, seasonal.revisionId);
    if (!eventKey || handledKeyRef.current === eventKey) return;
    handledKeyRef.current = eventKey;

    try {
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
        return;
      }
      if (sessionStorage.getItem(WELCOME_SESSION_KEY) === eventKey) {
        return;
      }
      if (Date.now() - mountTimeRef.current > WELCOME_MAX_LATE_START_MS) {
        return;
      }
      sessionStorage.setItem(WELCOME_SESSION_KEY, eventKey);
    } catch {
      return;
    }

    setFadingOut(false);
    setVisible(true);
    onActiveChangeRef.current?.(true);
    hideTimerRef.current = window.setTimeout(() => {
      dismiss();
    }, WELCOME_SHOW_MS);
  }, [mounted, seasonal, dismiss]);

  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") dismiss();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [visible, dismiss]);

  useEffect(() => {
    return () => {
      if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
      if (unmountTimerRef.current !== null) window.clearTimeout(unmountTimerRef.current);
      onActiveChangeRef.current?.(false);
    };
  }, []);

  if (!visible) return null;

  return <SeasonalFullPageLoading variant="curtain" fadingOut={fadingOut} onSkip={dismiss} />;
}


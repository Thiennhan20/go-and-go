"use client";

import { useEffect, useId, useRef, useState } from "react";

interface TurnstileRenderOptions {
  sitekey: string;
  action?: string;
  theme?: "light" | "dark" | "auto";
  size?: "normal" | "compact" | "flexible";
  appearance?: "always" | "execute" | "interaction-only";
  language?: string;
  callback?: (token: string) => void;
  "expired-callback"?: () => void;
  "error-callback"?: () => void;
  "timeout-callback"?: () => void;
}

interface TurnstileApi {
  render: (container: HTMLElement | string, options: TurnstileRenderOptions) => string;
  reset: (widgetId?: string) => void;
  remove: (widgetId?: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
    __tddTurnstileScriptPromise?: Promise<TurnstileApi>;
  }
}

const TURNSTILE_SCRIPT_SRC =
  "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

function loadTurnstileApi(): Promise<TurnstileApi> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Turnstile only runs in the browser."));
  }
  if (window.turnstile) {
    return Promise.resolve(window.turnstile);
  }
  if (window.__tddTurnstileScriptPromise) {
    return window.__tddTurnstileScriptPromise;
  }

  window.__tddTurnstileScriptPromise = new Promise<TurnstileApi>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${TURNSTILE_SCRIPT_SRC}"]`,
    );

    const resolveReady = () => {
      if (window.turnstile) {
        resolve(window.turnstile);
      } else {
        window.__tddTurnstileScriptPromise = undefined;
        reject(new Error("Turnstile API unavailable after script load."));
      }
    };

    const failLoad = () => {
      window.__tddTurnstileScriptPromise = undefined;
      reject(new Error("Failed to load Cloudflare Turnstile script."));
    };

    if (existing) {
      // Clear stale script from an earlier failed load so a subsequent attempt can reload cleanly.
      existing.remove();
    }

    const script = document.createElement("script");
    script.src = TURNSTILE_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.addEventListener("load", resolveReady, { once: true });
    script.addEventListener("error", failLoad, { once: true });
    document.head.appendChild(script);
  });

  return window.__tddTurnstileScriptPromise;
}

function readActiveDocumentTheme(): "light" | "dark" {
  if (typeof document === "undefined") return "light";
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

interface TurnstileWidgetProps {
  siteKey: string;
  action: string;
  resetNonce: number;
  onTokenChange: (token: string | null) => void;
}

export function TurnstileWidget({
  siteKey,
  action,
  resetNonce,
  onTokenChange,
}: TurnstileWidgetProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null);
  const onTokenChangeRef = useRef(onTokenChange);
  const lastResetNonceRef = useRef(resetNonce);
  const labelId = useId();

  const [theme, setTheme] = useState<"light" | "dark">(() => readActiveDocumentTheme());
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    onTokenChangeRef.current = onTokenChange;
  }, [onTokenChange]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    setTheme(readActiveDocumentTheme());

    const observer = new MutationObserver(() => {
      setTheme(readActiveDocumentTheme());
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!siteKey) return;
    let cancelled = false;
    setLoadFailed(false);
    onTokenChangeRef.current(null);

    loadTurnstileApi()
      .then((api) => {
        if (cancelled || !containerRef.current) return;
        if (widgetIdRef.current) {
          try {
            api.remove(widgetIdRef.current);
          } catch {
            // Ignore cleanup errors for stale widget IDs
          }
          widgetIdRef.current = null;
        }

        const renderedId = api.render(containerRef.current, {
          sitekey: siteKey,
          action,
          theme,
          size: "flexible",
          appearance: "always",
          language: "vi",
          callback: (token) => {
            if (!cancelled) {
              setLoadFailed(false);
              onTokenChangeRef.current(token);
            }
          },
          "expired-callback": () => {
            if (!cancelled) {
              onTokenChangeRef.current(null);
            }
          },
          "timeout-callback": () => {
            if (!cancelled) {
              onTokenChangeRef.current(null);
            }
          },
          "error-callback": () => {
            if (!cancelled) {
              onTokenChangeRef.current(null);
              setLoadFailed(true);
            }
          },
        });

        if (cancelled) {
          try {
            api.remove(renderedId);
          } catch {
            // Ignore cleanup errors after cancellation
          }
          return;
        }

        widgetIdRef.current = renderedId;
      })
      .catch(() => {
        if (!cancelled) {
          onTokenChangeRef.current(null);
          setLoadFailed(true);
        }
      });

    return () => {
      cancelled = true;
      onTokenChangeRef.current(null);
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // Ignore cleanup errors on unmount
        }
        widgetIdRef.current = null;
      }
    };
  }, [siteKey, action, theme]);

  useEffect(() => {
    if (lastResetNonceRef.current === resetNonce) return;
    lastResetNonceRef.current = resetNonce;
    onTokenChangeRef.current(null);
    if (widgetIdRef.current && window.turnstile) {
      try {
        window.turnstile.reset(widgetIdRef.current);
      } catch {
        // Ignore reset errors if widget is mid-teardown
      }
    }
  }, [resetNonce]);

  if (!siteKey) return null;

  return (
    <div aria-labelledby={labelId} className="space-y-1.5">
      <span id={labelId} className="sr-only">
        Xác minh bảo mật chống spam
      </span>
      <div
        ref={containerRef}
        className="min-h-[65px] w-full overflow-hidden rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)]"
      />
      {loadFailed && (
        <p role="alert" className="text-xs leading-relaxed text-[var(--status-danger)]">
          Không tải được hộp xác minh bảo mật (có thể do trình chặn quảng cáo hoặc mạng chậm). Hãy
          thử tải lại trang hoặc tắt chặn cho thiennhan.cv.
        </p>
      )}
    </div>
  );
}


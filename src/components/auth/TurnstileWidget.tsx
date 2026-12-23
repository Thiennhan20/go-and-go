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
  "before-interactive-callback"?: () => void;
  "after-interactive-callback"?: () => void;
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
  className?: string;
  onTokenChange: (token: string | null) => void;
  onInteractiveChange?: (interactive: boolean) => void;
  onLoadFailedChange?: (failed: boolean) => void;
}

export function TurnstileWidget({
  siteKey,
  action,
  resetNonce,
  className,
  onTokenChange,
  onInteractiveChange,
  onLoadFailedChange,
}: TurnstileWidgetProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null);
  const onTokenChangeRef = useRef(onTokenChange);
  const onInteractiveChangeRef = useRef(onInteractiveChange);
  const onLoadFailedChangeRef = useRef(onLoadFailedChange);
  const lastResetNonceRef = useRef(resetNonce);
  const labelId = useId();

  const [theme, setTheme] = useState<"light" | "dark">(() => readActiveDocumentTheme());
  const [isInteractive, setIsInteractive] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    onTokenChangeRef.current = onTokenChange;
    onInteractiveChangeRef.current = onInteractiveChange;
    onLoadFailedChangeRef.current = onLoadFailedChange;
  }, [onTokenChange, onInteractiveChange, onLoadFailedChange]);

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
    setIsInteractive(false);
    setLoadFailed(false);
    onTokenChangeRef.current(null);
    onInteractiveChangeRef.current?.(false);
    onLoadFailedChangeRef.current?.(false);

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
          appearance: "interaction-only",
          language: "vi",
          "before-interactive-callback": () => {
            if (!cancelled) {
              setIsInteractive(true);
              onInteractiveChangeRef.current?.(true);
            }
          },
          "after-interactive-callback": () => {
            if (!cancelled) {
              setIsInteractive(false);
              onInteractiveChangeRef.current?.(false);
            }
          },
          callback: (token) => {
            if (!cancelled) {
              setLoadFailed(false);
              onLoadFailedChangeRef.current?.(false);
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
              setIsInteractive(false);
              setLoadFailed(true);
              onTokenChangeRef.current(null);
              onInteractiveChangeRef.current?.(false);
              onLoadFailedChangeRef.current?.(true);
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
          setIsInteractive(false);
          setLoadFailed(true);
          onTokenChangeRef.current(null);
          onInteractiveChangeRef.current?.(false);
          onLoadFailedChangeRef.current?.(true);
        }
      });

    return () => {
      cancelled = true;
      onTokenChangeRef.current(null);
      onInteractiveChangeRef.current?.(false);
      onLoadFailedChangeRef.current?.(false);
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
    setIsInteractive(false);
    setLoadFailed(false);
    onTokenChangeRef.current(null);
    onInteractiveChangeRef.current?.(false);
    onLoadFailedChangeRef.current?.(false);
    if (widgetIdRef.current && window.turnstile) {
      try {
        window.turnstile.reset(widgetIdRef.current);
      } catch {
        // Ignore reset errors if widget is mid-teardown
      }
    }
  }, [resetNonce]);

  if (!siteKey) return null;

  const isVisible = isInteractive || loadFailed;

  return (
    <div
      role="group"
      aria-labelledby={labelId}
      className={isVisible ? [className, "space-y-1.5"].filter(Boolean).join(" ") : undefined}
    >
      <span id={labelId} className="sr-only">
        Xác minh bảo mật chống spam
      </span>
      <div
        ref={containerRef}
        className="w-full overflow-x-auto rounded-lg leading-none [&_iframe]:align-bottom"
      />
      {loadFailed && (
        <div role="alert" className="space-y-1.5 text-xs leading-relaxed text-[var(--status-danger)]">
          <p>
            Không tải được hộp xác minh bảo mật (có thể do trình chặn quảng cáo hoặc mạng chậm).
            Hãy thử tải lại hoặc tắt trình chặn quảng cáo cho trang web này.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex min-h-9 items-center rounded-lg border border-[var(--status-danger)]/35 bg-[var(--status-danger-soft)] px-3 text-xs font-semibold text-[var(--status-danger)] hover:opacity-90"
          >
            Thử tải lại trang
          </button>
        </div>
      )}
    </div>
  );
}

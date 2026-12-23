"use client";

import { Check, Copy, ExternalLink } from "lucide-react";
import { useEffect, useState } from "react";
import { trackEvent } from "@/lib/analytics/client";

interface GoogleAuthButtonProps {
  nextPath?: string;
  disabled?: boolean;
  onBeforeRedirect?: () => void;
}

const IN_APP_UA_RE = /Zalo|FBAN|FBAV|FB_IAB|Instagram|Line\/|Messenger/i;

function copyTextFallback(text: string): boolean {
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function GoogleAuthButton({
  nextPath,
  disabled = false,
  onBeforeRedirect,
}: GoogleAuthButtonProps) {
  const [redirecting, setRedirecting] = useState(false);
  const [inAppBrowser, setInAppBrowser] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);

  useEffect(() => {
    if (typeof navigator !== "undefined" && IN_APP_UA_RE.test(navigator.userAgent || "")) {
      setInAppBrowser(true);
    }
    const handlePageShow = () => setRedirecting(false);
    window.addEventListener("pageshow", handlePageShow);
    return () => window.removeEventListener("pageshow", handlePageShow);
  }, []);

  function handleGoogleSignIn() {
    if (disabled || redirecting || inAppBrowser) return;
    setRedirecting(true);
    trackEvent("auth_google_clicked");
    onBeforeRedirect?.();

    const resolvedNext =
      nextPath ??
      (typeof window !== "undefined"
        ? `${window.location.pathname}${window.location.search}`
        : "/");

    window.location.assign(`/api/auth/oauth/google?next=${encodeURIComponent(resolvedNext)}`);
  }

  async function handleCopyCurrentUrl() {
    if (typeof window === "undefined") return;
    const url = window.location.href;
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        copied = true;
      }
    } catch {
      copied = false;
    }
    if (!copied) {
      copied = copyTextFallback(url);
    }
    if (copied) {
      setCopyFailed(false);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2500);
    } else {
      setCopyFailed(true);
    }
  }

  return (
    <div className="mt-4 space-y-3">
      <div className="relative flex items-center">
        <div className="h-px flex-1 bg-[var(--border-paper)]" />
        <span className="px-3 text-xs font-medium text-[var(--ink-muted)]">hoặc</span>
        <div className="h-px flex-1 bg-[var(--border-paper)]" />
      </div>

      {inAppBrowser ? (
        <div className="space-y-2.5 rounded-xl border border-[var(--status-warning)]/35 bg-[var(--status-warning-soft)] p-3 text-xs text-[var(--ink-primary)]">
          <div className="flex items-start gap-2">
            <ExternalLink
              className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-warning)]"
              aria-hidden="true"
            />
            <p className="leading-relaxed">
              Google không cho đăng nhập bên trong trình duyệt của <strong>Zalo / Messenger</strong>.
              Hãy bấm nút <strong>⋯</strong> góc trên → <strong>Mở bằng Safari / Chrome</strong> để
              dùng Google, hoặc đăng nhập bằng Email ngay bên trên.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleCopyCurrentUrl()}
            className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
          >
            {copiedUrl ? (
              <>
                <Check className="h-3.5 w-3.5 text-[var(--status-finalized)]" aria-hidden="true" />
                <span aria-live="polite">Đã sao chép link · Dán vào Safari / Chrome</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Sao chép link trang này</span>
              </>
            )}
          </button>
          {copyFailed && (
            <p role="alert" className="text-[11px] font-medium text-[var(--status-danger)]">
              Trình duyệt này chặn sao chép tự động. Hãy bấm biểu tượng ⋯ góc trên để mở bằng Safari / Chrome.
            </p>
          )}
        </div>
      ) : (
        <button
          type="button"
          disabled={disabled || redirecting}
          onClick={handleGoogleSignIn}
          className="flex min-h-11 w-full items-center justify-center gap-2.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-sm font-semibold text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-subtle)] disabled:opacity-60"
        >
          <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.1.74-2.51 1.18-4.22 1.18-3.24 0-5.99-2.19-6.97-5.14H1.03v3.14C3.05 21.18 7.21 24 12 24Z"
            />
            <path
              fill="#FBBC05"
              d="M5.03 14.03a7.2 7.2 0 0 1 0-4.06V6.83H1.03a11.98 11.98 0 0 0 0 10.34l4-3.14Z"
            />
            <path
              fill="#EA4335"
              d="M12 4.83c1.8 0 3.41.62 4.68 1.83l3.51-3.51C18.07 1.19 15.3 0 12 0 7.21 0 3.05 2.82 1.03 6.83l4 3.14c.98-2.95 3.73-5.14 6.97-5.14Z"
            />
          </svg>
          <span>{redirecting ? "Đang chuyển đến Google..." : "Tiếp tục với Google"}</span>
        </button>
      )}
    </div>
  );
}

"use client";

import { AlertTriangle, CheckCircle2, Info, ShieldAlert, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { GlobalNoticeTone } from "@/lib/data/app-settings";

interface GlobalNoticeBannerProps {
  text: string;
  tone: GlobalNoticeTone;
  dismissible?: boolean;
  adminHref?: string;
}

const TONE_STYLES: Record<GlobalNoticeTone, string> = {
  info: "border-[var(--border-paper)] bg-[var(--bg-subtle)] text-[var(--ink-primary)]",
  warning:
    "border-[var(--status-warning)]/30 bg-[var(--status-warning-soft)] text-[var(--status-warning)]",
  danger:
    "border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] text-[var(--status-danger)]",
  success:
    "border-[var(--status-finalized)]/30 bg-[var(--status-finalized-soft)] text-[var(--status-finalized)]",
};

const TONE_ICON = {
  info: Info,
  warning: AlertTriangle,
  danger: ShieldAlert,
  success: CheckCircle2,
} as const;

export function GlobalNoticeBanner({
  text,
  tone,
  dismissible = true,
  adminHref,
}: GlobalNoticeBannerProps) {
  const storageKey = `go-and-go-notice:${tone}:${text.slice(0, 64)}`;
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (!dismissible) return;
    try {
      if (sessionStorage.getItem(storageKey) === "1") {
        setDismissed(true);
      }
    } catch {
      // ignore storage restrictions
    }
  }, [dismissible, storageKey]);

  if (dismissed || !text.trim()) return null;

  const Icon = TONE_ICON[tone] ?? Info;

  return (
    <div
      role="status"
      className={`border-b px-4 py-2.5 text-xs font-semibold sm:text-sm ${TONE_STYLES[tone]}`}
    >
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
          <p className="break-words leading-snug">{text}</p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {adminHref && (
            <Link
              href={adminHref}
              className="whitespace-nowrap rounded-lg border border-current/25 px-2.5 py-1 text-xs font-bold hover:bg-black/5"
            >
              Mở cài đặt
            </Link>
          )}
          {dismissible && (
            <button
              type="button"
              aria-label="Đóng thông báo"
              onClick={() => {
                setDismissed(true);
                try {
                  sessionStorage.setItem(storageKey, "1");
                } catch {
                  // ignore storage errors
                }
              }}
              className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-black/10"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}


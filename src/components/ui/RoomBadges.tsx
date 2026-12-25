"use client";

import { Clock, Globe, Lock } from "lucide-react";
import { useMinuteClock } from "@/lib/client/use-minute-clock";
import { formatRemaining24h } from "@/lib/domain/room-expiry";
import type { RoomVisibility } from "@/lib/domain/types";

interface RoomBadgesProps {
  visibility: RoomVisibility;
  expiresAt?: string;
  expiredLabel?: string;
  variant?: "default" | "overlay";
  showRemaining?: boolean;
  className?: string;
}

export function RoomBadges({
  visibility,
  expiresAt,
  expiredLabel,
  variant = "default",
  showRemaining = false,
  className = "",
}: RoomBadgesProps) {
  const isPrivate = visibility === "private";
  const nowMs = useMinuteClock();
  const remaining = expiresAt && nowMs !== null ? formatRemaining24h(expiresAt, new Date(nowMs)) : null;
  const remainingLabel = remaining
    ? remaining.expired && expiredLabel
      ? expiredLabel
      : remaining.label
    : null;

  if (variant === "overlay") {
    return (
      <div className={`flex flex-wrap items-center gap-2 text-xs font-semibold text-white ${className}`}>
        <span className="inline-flex items-center gap-1 rounded-full bg-black/65 px-2.5 py-1 text-white backdrop-blur-xs">
          {isPrivate ? (
            <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
          ) : (
            <Globe className="h-3 w-3 shrink-0" aria-hidden="true" />
          )}
          <span>{isPrivate ? "Riêng tư" : "Công khai"}</span>
        </span>
        {showRemaining && remaining && (
          <span
            suppressHydrationWarning
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 tabular-nums backdrop-blur-xs ${
              remaining.expired ? "bg-black/55 text-white/85" : "bg-black/65 text-white"
            }`}
          >
            <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>{remainingLabel}</span>
          </span>
        )}
      </div>
    );
  }

  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className}`}>
      <span
        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
          isPrivate
            ? "bg-[var(--ink-primary)] text-[var(--bg-paper)]"
            : "bg-[var(--status-finalized-soft)] text-[var(--status-finalized)]"
        }`}
      >
        {isPrivate ? (
          <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
        ) : (
          <Globe className="h-3 w-3 shrink-0" aria-hidden="true" />
        )}
        <span>{isPrivate ? "Riêng tư" : "Công khai"}</span>
      </span>
      {showRemaining && remaining && (
        <span
          suppressHydrationWarning
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums ${
            remaining.expired
              ? "bg-[var(--bg-subtle)] text-[var(--ink-secondary)]"
              : "bg-[var(--accent-brick-soft)] text-[var(--accent-brick)]"
          }`}
        >
          <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>{remainingLabel}</span>
        </span>
      )}
    </div>
  );
}

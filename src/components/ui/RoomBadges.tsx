"use client";

import { Clock, Globe, Lock } from "lucide-react";
import { formatRemaining24h, getSessionLabel } from "@/lib/domain/session-types";
import type { RoomVisibility, SessionType } from "@/lib/domain/types";

interface RoomBadgesProps {
  visibility: RoomVisibility;
  sessionType: SessionType;
  expiresAt?: string;
  variant?: "default" | "overlay";
  showRemaining?: boolean;
  className?: string;
}

export function RoomBadges({
  visibility,
  sessionType,
  expiresAt,
  variant = "default",
  showRemaining = false,
  className = "",
}: RoomBadgesProps) {
  const isPrivate = visibility === "private";
  const remaining = expiresAt ? formatRemaining24h(expiresAt) : null;

  if (variant === "overlay") {
    return (
      <div className={`flex flex-wrap items-center gap-2 text-xs font-semibold ${className}`}>
        <span className="inline-flex items-center gap-1 rounded-full bg-black/50 px-2.5 py-1 backdrop-blur-xs">
          {isPrivate ? (
            <Lock className="h-3 w-3" aria-hidden="true" />
          ) : (
            <Globe className="h-3 w-3" aria-hidden="true" />
          )}
          <span>{isPrivate ? "Riêng tư" : "Công khai"}</span>
        </span>
        <span className="rounded-full bg-white/20 px-2.5 py-1 backdrop-blur-xs">
          {getSessionLabel(sessionType)}
        </span>
        {showRemaining && remaining && (
          <span className="inline-flex items-center gap-1 rounded-full bg-black/50 px-2.5 py-1 tabular-nums backdrop-blur-xs">
            <Clock className="h-3 w-3" aria-hidden="true" />
            <span>{remaining.label}</span>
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
          <Lock className="h-3 w-3" aria-hidden="true" />
        ) : (
          <Globe className="h-3 w-3" aria-hidden="true" />
        )}
        <span>{isPrivate ? "Riêng tư" : "Công khai"}</span>
      </span>
      <span className="rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 text-xs font-semibold text-[var(--ink-secondary)]">
        {getSessionLabel(sessionType)}
      </span>
      {showRemaining && remaining && (
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums ${
            remaining.expired
              ? "bg-[var(--bg-subtle)] text-[var(--ink-muted)]"
              : "bg-[var(--accent-brick-soft)] text-[var(--accent-brick)]"
          }`}
        >
          <Clock className="h-3 w-3" aria-hidden="true" />
          <span>{remaining.label}</span>
        </span>
      )}
    </div>
  );
}


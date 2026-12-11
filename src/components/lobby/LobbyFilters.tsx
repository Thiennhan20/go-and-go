"use client";

import { Search } from "lucide-react";
import { ALL_SESSION_TYPES } from "@/lib/domain/session-types";
import type { RoomVisibility, SessionType } from "@/lib/domain/types";

interface LobbyFiltersProps {
  query: string;
  sessionFilter: SessionType | "all";
  visibilityFilter: RoomVisibility | "all";
  showExpired: boolean;
  onQueryChange: (value: string) => void;
  onSessionFilterChange: (value: SessionType | "all") => void;
  onVisibilityFilterChange: (value: RoomVisibility | "all") => void;
  onShowExpiredChange: (value: boolean) => void;
}

export function LobbyFilters({
  query,
  sessionFilter,
  visibilityFilter,
  showExpired,
  onQueryChange,
  onSessionFilterChange,
  onVisibilityFilterChange,
  onShowExpiredChange,
}: LobbyFiltersProps) {
  return (
    <div className="mt-4 space-y-3 border-t border-[var(--border-paper)] pt-4">
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-[var(--ink-muted)]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder="Tìm phòng theo tên, khu vực, món ăn hoặc hoạt động..."
            className="min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] pl-10 pr-3.5 text-base sm:text-sm"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(["all", "public", "private"] as const).map((vis) => (
            <button
              key={vis}
              type="button"
              onClick={() => onVisibilityFilterChange(vis)}
              className={`min-h-10 rounded-xl border px-3 text-xs font-semibold transition-colors ${
                visibilityFilter === vis
                  ? "border-[var(--ink-primary)] bg-[var(--ink-primary)] text-[var(--bg-paper)]"
                  : "border-[var(--border-paper)] bg-[var(--bg-paper)] text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
              }`}
            >
              {vis === "all" && "Tất cả phòng"}
              {vis === "public" && "Công khai"}
              {vis === "private" && "Riêng tư"}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onSessionFilterChange("all")}
            className={`min-h-9 rounded-full border px-3 text-xs font-semibold ${
              sessionFilter === "all"
                ? "border-[var(--accent-brick)] bg-[var(--accent-brick-soft)] text-[var(--accent-brick)]"
                : "border-[var(--border-paper)] bg-[var(--bg-paper)] text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
            }`}
          >
            Mọi buổi
          </button>
          {ALL_SESSION_TYPES.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => onSessionFilterChange(s.id)}
              className={`min-h-9 rounded-full border px-3 text-xs font-semibold ${
                sessionFilter === s.id
                  ? "border-[var(--accent-brick)] bg-[var(--accent-brick-soft)] text-[var(--accent-brick)]"
                  : "border-[var(--border-paper)] bg-[var(--bg-paper)] text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
              }`}
            >
              {s.shortLabel}
            </button>
          ))}
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[var(--ink-secondary)]">
          <input
            type="checkbox"
            checked={showExpired}
            onChange={(e) => onShowExpiredChange(e.target.checked)}
            className="h-4 w-4 accent-[var(--accent-brick)]"
          />
          <span>Hiện cả phòng đã hết 24h</span>
        </label>
      </div>
    </div>
  );
}


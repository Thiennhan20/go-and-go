"use client";

import { Search, X } from "lucide-react";
import type { RoomVisibility } from "@/lib/domain/types";

interface LobbyFiltersProps {
  query: string;
  visibilityFilter: RoomVisibility | "all";
  showExpired: boolean;
  onQueryChange: (value: string) => void;
  onVisibilityFilterChange: (value: RoomVisibility | "all") => void;
  onShowExpiredChange: (value: boolean) => void;
}

export function LobbyFilters({
  query,
  visibilityFilter,
  showExpired,
  onQueryChange,
  onVisibilityFilterChange,
  onShowExpiredChange,
}: LobbyFiltersProps) {
  return (
    <div className="mt-4 space-y-3 border-t border-[var(--border-paper)] pt-4">
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <label htmlFor="lobby-search-input" className="sr-only">
            Tìm kiếm phòng
          </label>
          <Search
            className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-[var(--ink-muted)]"
            aria-hidden="true"
          />
          <input
            id="lobby-search-input"
            type="search"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder="Tìm phòng theo tên, khu vực, món ăn hoặc hoạt động..."
            className={`min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] pl-10 text-base sm:text-sm ${
              query.length > 0 ? "pr-11" : "pr-3.5"
            }`}
          />
          {query.length > 0 && (
            <button
              type="button"
              onClick={() => onQueryChange("")}
              aria-label="Xóa từ khóa tìm kiếm"
              className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(["all", "public", "private"] as const).map((vis) => (
            <button
              key={vis}
              type="button"
              aria-pressed={visibilityFilter === vis}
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

      <div className="flex items-center sm:justify-end">
        <label className="inline-flex cursor-pointer items-center gap-2 py-1 text-xs font-medium text-[var(--ink-secondary)]">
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

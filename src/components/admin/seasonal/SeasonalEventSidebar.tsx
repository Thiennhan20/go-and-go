"use client";

import { CalendarClock } from "lucide-react";
import type { SeasonalEventDto } from "@/lib/data/seasonal";
import {
  EventStatusBadge,
  formatDateVn,
  type SeasonalStatusFilter,
} from "./seasonal-utils";

interface SeasonalEventSidebarProps {
  totalCount: number;
  filteredEvents: SeasonalEventDto[];
  selectedEventId: string | null;
  eventSearch: string;
  eventStatusFilter: SeasonalStatusFilter;
  onSearchChange: (val: string) => void;
  onStatusFilterChange: (val: SeasonalStatusFilter) => void;
  onSelectEvent: (eventId: string) => void;
}

const FILTER_OPTIONS: ReadonlyArray<readonly [SeasonalStatusFilter, string]> = [
  ["all", "Tất cả"],
  ["live", "Đang chạy"],
  ["upcoming", "Sắp tới"],
  ["failed", "Lỗi"],
  ["past", "Đã qua"],
];

export function SeasonalEventSidebar({
  totalCount,
  filteredEvents,
  selectedEventId,
  eventSearch,
  eventStatusFilter,
  onSearchChange,
  onStatusFilterChange,
  onSelectEvent,
}: SeasonalEventSidebarProps) {
  return (
    <aside className="h-fit max-h-72 space-y-2 overflow-y-auto rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-3.5 lg:max-h-[820px]">
      <div className="flex items-center gap-1.5 px-1.5 pb-1 text-xs font-bold text-[var(--ink-muted)]">
        <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
        Lịch dịp lễ ({filteredEvents.length}/{totalCount})
      </div>
      <input
        type="search"
        value={eventSearch}
        onChange={(e) => onSearchChange(e.target.value)}
        placeholder="Tìm dịp lễ..."
        aria-label="Tìm dịp lễ"
        className="min-h-9 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-2.5 text-xs"
      />
      <div className="flex flex-wrap gap-1 pb-1">
        {FILTER_OPTIONS.map(([val, label]) => (
          <button
            key={val}
            type="button"
            aria-pressed={eventStatusFilter === val}
            onClick={() => onStatusFilterChange(val)}
            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
              eventStatusFilter === val
                ? "bg-[var(--ink-primary)] text-[var(--bg-paper)]"
                : "bg-[var(--bg-paper)] text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {filteredEvents.map((ev) => {
        const active = ev.id === selectedEventId;
        return (
          <button
            key={ev.id}
            type="button"
            aria-current={active ? "true" : undefined}
            onClick={() => onSelectEvent(ev.id)}
            className={`w-full space-y-1 rounded-xl border p-3 text-left transition-colors ${
              active
                ? "border-[var(--accent-brick)] bg-[var(--accent-brick-soft)]/50"
                : "border-[var(--border-paper)] bg-[var(--bg-paper)] hover:bg-[var(--bg-subtle)]"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-sm font-bold text-[var(--ink-primary)]">
                {ev.name}
              </span>
              <EventStatusBadge ev={ev} />
            </div>
            <p className="text-[11px] tabular-nums text-[var(--ink-muted)]">
              {formatDateVn(ev.startsAt)} → {formatDateVn(ev.endsAt)} · tạo trước {ev.leadDays}n
            </p>
          </button>
        );
      })}
    </aside>
  );
}


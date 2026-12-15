"use client";

import { AlertCircle, LocateFixed, MapPin, Pencil, Search } from "lucide-react";
import Link from "next/link";
import { SelectMenu } from "@/components/ui/SelectMenu";
import { FILTERABLE_CATEGORIES } from "@/lib/domain/places-categories";
import type { GroupRole, PlaceCategory } from "@/lib/domain/types";

interface ExploreSearchBarProps {
  groupId: string;
  myRole: GroupRole | null;
  keyword: string;
  radiusM: number;
  category: PlaceCategory | "all";
  searching: boolean;
  pickMode: boolean;
  geoMessage: string | null;
  searchNotice: string | null;
  actionMessage: string | null;
  onKeywordChange: (value: string) => void;
  onRadiusChange: (value: number) => void;
  onSelectCategory: (cat: PlaceCategory | "all") => void;
  onSubmitSearch: () => void;
  onUseMyLocation: () => void;
  onTogglePickMode: () => void;
  onOpenManualAddress: () => void;
}

export function ExploreSearchBar({
  groupId,
  myRole,
  keyword,
  radiusM,
  category,
  searching,
  pickMode,
  geoMessage,
  searchNotice,
  actionMessage,
  onKeywordChange,
  onRadiusChange,
  onSelectCategory,
  onSubmitSearch,
  onUseMyLocation,
  onTogglePickMode,
  onOpenManualAddress,
}: ExploreSearchBarProps) {
  return (
    <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-4 space-y-3.5">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSubmitSearch();
        }}
        className="flex flex-col gap-2.5 sm:flex-row"
      >
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-[var(--ink-muted)]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={keyword}
            onChange={(e) => onKeywordChange(e.target.value)}
            placeholder="Tìm theo tên món, quán cà phê hoặc địa điểm..."
            className="min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] pl-10 pr-3.5 text-base sm:text-sm"
          />
        </div>
        <div className="flex items-center gap-2">
          <SelectMenu
            id="radius-select"
            ariaLabel="Bán kính tìm kiếm"
            value={String(radiusM)}
            onChange={(val) => onRadiusChange(Number(val))}
            options={[
              { value: "500", label: "500 m" },
              { value: "1000", label: "1 km" },
              { value: "2000", label: "2 km" },
              { value: "3000", label: "3 km" },
            ]}
            className="w-28 shrink-0"
          />
          <button
            type="submit"
            disabled={searching}
            className="min-h-11 rounded-xl bg-[var(--ink-primary)] px-5 text-sm font-semibold text-[var(--bg-paper)] hover:opacity-90 disabled:opacity-60"
          >
            {searching ? "Đang tìm..." : "Tìm"}
          </button>
        </div>
      </form>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => onSelectCategory("all")}
          className={`min-h-10 rounded-full border px-3.5 text-xs font-semibold ${
            category === "all"
              ? "border-[var(--ink-primary)] bg-[var(--ink-primary)] text-[var(--bg-paper)]"
              : "border-[var(--border-paper)] bg-[var(--bg-paper)] text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
          }`}
        >
          Tất cả
        </button>
        {FILTERABLE_CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => onSelectCategory(cat.id)}
            className={`min-h-10 rounded-full border px-3.5 text-xs font-semibold ${
              category === cat.id
                ? "border-[var(--ink-primary)] bg-[var(--ink-primary)] text-[var(--bg-paper)]"
                : "border-[var(--border-paper)] bg-[var(--bg-paper)] text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-paper)] pt-3">
        <button
          type="button"
          onClick={onUseMyLocation}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3.5 text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
        >
          <LocateFixed className="h-3.5 w-3.5 text-[var(--accent-brick)]" aria-hidden="true" />
          <span>Dùng vị trí của tôi</span>
        </button>

        {myRole === "owner" && (
          <>
            <button
              type="button"
              onClick={onTogglePickMode}
              className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-semibold ${
                pickMode
                  ? "border-[var(--accent-brick)] bg-[var(--accent-brick-soft)] text-[var(--accent-brick)]"
                  : "border-[var(--border-strong)] bg-[var(--bg-paper)] text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
              }`}
            >
              <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{pickMode ? "Đang chọn trên bản đồ..." : "Chọn trên bản đồ"}</span>
            </button>

            <button
              type="button"
              onClick={onOpenManualAddress}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] px-3 text-xs font-semibold text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Nhập địa chỉ</span>
            </button>
          </>
        )}
      </div>

      {geoMessage && (
        <div
          role="status"
          className="rounded-xl border border-[var(--border-paper)] bg-[var(--status-warning-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--status-warning)]"
        >
          {geoMessage}
        </div>
      )}

      {searchNotice && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-xs text-[var(--ink-secondary)]"
        >
          <AlertCircle
            className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-warning)]"
            aria-hidden="true"
          />
          <span>{searchNotice}</span>
        </div>
      )}

      {actionMessage && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-xl border border-[var(--status-finalized)]/30 bg-[var(--status-finalized-soft)] px-3.5 py-2.5 text-sm font-medium text-[var(--status-finalized)]"
        >
          <span>{actionMessage}</span>
          <Link href={`/groups/${groupId}/today`} className="shrink-0 font-bold underline">
            Xem kèo hôm nay
          </Link>
        </div>
      )}
    </section>
  );
}


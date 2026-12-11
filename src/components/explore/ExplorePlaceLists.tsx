"use client";

import { Check } from "lucide-react";
import type { MutableRefObject } from "react";
import { getCategoryLabel } from "@/lib/domain/places-categories";
import type { ExplorePlaceResult, HydratedPlace, PlacesSearchResponse } from "@/lib/domain/types";

interface ExplorePlaceListsProps {
  exploreResults: ExplorePlaceResult[];
  filteredSavedPlaces: HydratedPlace[];
  nominatedPlaceIds: { ids: Set<string>; googleIds: Set<string> };
  selectedId: string | null;
  pollIsOpen: boolean;
  nominatingKey: string | null;
  searchStatus: PlacesSearchResponse["status"] | "idle";
  listItemRefs: MutableRefObject<Record<string, HTMLLIElement | null>>;
  onNominateGoogle: (item: ExplorePlaceResult) => void;
  onNominateSaved: (place: HydratedPlace) => void;
}

export function ExplorePlaceLists({
  exploreResults,
  filteredSavedPlaces,
  nominatedPlaceIds,
  selectedId,
  pollIsOpen,
  nominatingKey,
  searchStatus,
  listItemRefs,
  onNominateGoogle,
  onNominateSaved,
}: ExplorePlaceListsProps) {
  return (
    <>
      {exploreResults.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold">
              Kết quả từ Google Places ({exploreResults.length})
            </h2>
            <span className="text-xs text-[var(--ink-muted)]">Nguồn: Google Maps</span>
          </div>
          <ul className="space-y-2.5">
            {exploreResults.map((item) => {
              const alreadyNominated = nominatedPlaceIds.googleIds.has(item.googlePlaceId);
              const isSelected = selectedId === item.googlePlaceId;
              return (
                <li
                  key={item.googlePlaceId}
                  ref={(el) => {
                    listItemRefs.current[item.googlePlaceId] = el;
                  }}
                  className={`rounded-2xl border p-4 transition-colors ${
                    isSelected
                      ? "border-[var(--accent-brick)] bg-[var(--accent-brick-soft)]/30"
                      : "border-[var(--border-paper)] bg-[var(--bg-surface)]"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <h3 className="font-bold text-[var(--ink-primary)]">{item.name}</h3>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ink-secondary)]">
                        <span className="rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 font-semibold">
                          {item.primaryTypeLabel || getCategoryLabel(item.category)}
                        </span>
                      </div>
                      {item.address && (
                        <p className="text-xs text-[var(--ink-secondary)]">{item.address}</p>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={!pollIsOpen || alreadyNominated || nominatingKey === item.googlePlaceId}
                      onClick={() => onNominateGoogle(item)}
                      className={`inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold ${
                        alreadyNominated
                          ? "bg-[var(--status-finalized-soft)] text-[var(--status-finalized)]"
                          : "bg-[var(--accent-brick)] text-white hover:bg-[var(--accent-brick-hover)] disabled:opacity-50"
                      }`}
                    >
                      {alreadyNominated ? (
                        <>
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Đã đề xuất</span>
                        </>
                      ) : (
                        <span>
                          {nominatingKey === item.googlePlaceId ? "Đang thêm..." : "Đề xuất"}
                        </span>
                      )}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold">
            Địa điểm đã lưu trong phòng ({filteredSavedPlaces.length})
          </h2>
          {searchStatus === "unconfigured" && (
            <span className="text-xs text-[var(--ink-muted)]">
              Chạy ổn định không cần Google key
            </span>
          )}
        </div>

        {filteredSavedPlaces.length === 0 ? (
          <div className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5 text-center text-sm text-[var(--ink-secondary)]">
            Chưa có địa điểm nào khớp bộ lọc. Hãy bấm “Thêm quán thủ công” ở góc trên.
          </div>
        ) : (
          <ul className="space-y-2.5">
            {filteredSavedPlaces.map((place) => {
              const alreadyNominated = nominatedPlaceIds.ids.has(place.id);
              const isSelected = selectedId === place.id;
              return (
                <li
                  key={place.id}
                  ref={(el) => {
                    listItemRefs.current[place.id] = el;
                  }}
                  className={`rounded-2xl border p-4 transition-colors ${
                    isSelected
                      ? "border-[var(--accent-brick)] bg-[var(--accent-brick-soft)]/30"
                      : "border-[var(--border-paper)] bg-[var(--bg-surface)]"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <h3 className="font-bold text-[var(--ink-primary)]">{place.displayName}</h3>
                      <span className="inline-block rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 text-xs font-semibold text-[var(--ink-secondary)]">
                        {getCategoryLabel(place.category)}
                      </span>
                      {place.displayAddress && (
                        <p className="text-xs text-[var(--ink-secondary)]">
                          {place.displayAddress}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={!pollIsOpen || alreadyNominated || nominatingKey === place.id}
                      onClick={() => onNominateSaved(place)}
                      className={`inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold ${
                        alreadyNominated
                          ? "bg-[var(--status-finalized-soft)] text-[var(--status-finalized)]"
                          : "bg-[var(--accent-brick)] text-white hover:bg-[var(--accent-brick-hover)] disabled:opacity-50"
                      }`}
                    >
                      {alreadyNominated ? (
                        <>
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Đã đề xuất</span>
                        </>
                      ) : (
                        <span>{nominatingKey === place.id ? "Đang thêm..." : "Đề xuất"}</span>
                      )}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}


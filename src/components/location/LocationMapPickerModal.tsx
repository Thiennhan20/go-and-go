"use client";

import { Loader2, LocateFixed, MapPin, Search, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { ModalFrame } from "@/components/ui/ModalFrame";
import {
  type ClientLocationSearchItem,
  formatAccuracyWarning,
  formatCoordsFallback,
  requestCurrentPosition,
  reverseGeocodeClient,
  searchLocationClient,
} from "@/lib/client/geolocation";
import { useBodyScrollLock } from "@/lib/client/use-body-scroll-lock";
import { LeafletMapCanvas } from "./LeafletMapCanvas";

const DEFAULT_CENTER = { lat: 10.7769, lng: 106.7009 };

interface LocationMapPickerModalProps {
  open: boolean;
  initialLat: number | null;
  initialLng: number | null;
  initialLabel?: string;
  onClose: () => void;
  onConfirm: (picked: { lat: number; lng: number; label: string }) => void;
}

export function LocationMapPickerModal({
  open,
  initialLat,
  initialLng,
  initialLabel = "",
  onClose,
  onConfirm,
}: LocationMapPickerModalProps) {
  const [coords, setCoords] = useState<{ lat: number; lng: number }>({
    lat: initialLat ?? DEFAULT_CENTER.lat,
    lng: initialLng ?? DEFAULT_CENTER.lng,
  });
  const [resolvedLabel, setResolvedLabel] = useState<string>(initialLabel);
  const [resolving, setResolving] = useState(false);
  const [locating, setLocating] = useState(false);

  const [searchText, setSearchText] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchDone, setSearchDone] = useState(false);
  const [searchResults, setSearchResults] = useState<ClientLocationSearchItem[]>([]);
  const [highlightedIdx, setHighlightedIdx] = useState(-1);
  const [gpsError, setGpsError] = useState<string | null>(null);

  const reverseAbortRef = useRef<AbortController | null>(null);
  const reverseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const gpsAbortRef = useRef<AbortController | null>(null);

  useBodyScrollLock(open);

  const runSearch = useCallback(async (query: string) => {
    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;
    setSearching(true);
    setSearchDone(false);
    setHighlightedIdx(-1);
    const items = await searchLocationClient(query, controller.signal);
    if (!controller.signal.aborted) {
      setSearchResults(items);
      setSearchDone(true);
      setSearching(false);
    }
  }, []);

  const scheduleReverseGeocode = useCallback((lat: number, lng: number) => {
    if (reverseTimerRef.current) clearTimeout(reverseTimerRef.current);
    reverseAbortRef.current?.abort();
    setResolvedLabel("");
    setResolving(true);

    reverseTimerRef.current = setTimeout(() => {
      const controller = new AbortController();
      reverseAbortRef.current = controller;
      void reverseGeocodeClient(lat, lng, controller.signal).then((label) => {
        if (controller.signal.aborted) return;
        setResolvedLabel(label || formatCoordsFallback(lat, lng));
        setResolving(false);
      });
    }, 280);
  }, []);

  useEffect(() => {
    if (!open) {
      reverseAbortRef.current?.abort();
      searchAbortRef.current?.abort();
      gpsAbortRef.current?.abort();
      gpsAbortRef.current = null;
      if (reverseTimerRef.current) clearTimeout(reverseTimerRef.current);
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
      return;
    }

    const startLat = initialLat ?? DEFAULT_CENTER.lat;
    const startLng = initialLng ?? DEFAULT_CENTER.lng;
    setCoords({ lat: startLat, lng: startLng });
    setResolvedLabel(initialLabel.trim());
    setSearchText("");
    setSearchResults([]);
    setSearchDone(false);
    setHighlightedIdx(-1);
    setSearching(false);
    setResolving(false);
    setLocating(false);
    setGpsError(null);

    if (initialLat != null && initialLng != null && !initialLabel.trim()) {
      scheduleReverseGeocode(startLat, startLng);
    }
  }, [open, initialLat, initialLng, initialLabel, scheduleReverseGeocode]);

  useEffect(() => {
    if (searchTimerRef.current) {
      clearTimeout(searchTimerRef.current);
      searchTimerRef.current = null;
    }

    if (!open) {
      searchAbortRef.current?.abort();
      return;
    }

    const trimmed = searchText.trim();
    if (trimmed.length < 2) {
      searchAbortRef.current?.abort();
      setSearchResults([]);
      setSearchDone(false);
      setHighlightedIdx(-1);
      setSearching(false);
      return;
    }

    searchTimerRef.current = setTimeout(() => {
      void runSearch(trimmed);
    }, 400);

    return () => {
      if (searchTimerRef.current) {
        clearTimeout(searchTimerRef.current);
        searchTimerRef.current = null;
      }
    };
  }, [open, searchText, runSearch]);

  if (!open) return null;

  function handlePickPoint(lat: number, lng: number) {
    gpsAbortRef.current?.abort();
    gpsAbortRef.current = null;
    setLocating(false);
    setCoords({ lat, lng });
    setGpsError(null);
    setSearchResults([]);
    setSearchDone(false);
    scheduleReverseGeocode(lat, lng);
  }

  async function handleSnapToGps() {
    gpsAbortRef.current?.abort();
    const controller = new AbortController();
    gpsAbortRef.current = controller;
    setLocating(true);
    setGpsError(null);
    const pos = await requestCurrentPosition(undefined, controller.signal);
    if (controller.signal.aborted || gpsAbortRef.current !== controller) return;
    setLocating(false);
    if (!pos.ok) {
      setGpsError(
        pos.reason === "denied"
          ? "Chưa được cấp quyền GPS. Hãy chạm trực tiếp bản đồ để chọn vị trí."
          : "Không lấy được vị trí GPS lúc này. Hãy chạm bản đồ hoặc tìm địa chỉ.",
      );
      return;
    }
    const accuracyWarn = formatAccuracyWarning(pos.accuracy);
    if (accuracyWarn) {
      setGpsError(accuracyWarn);
    }
    setCoords({ lat: pos.lat, lng: pos.lng });
    setSearchResults([]);
    setSearchDone(false);
    scheduleReverseGeocode(pos.lat, pos.lng);
  }

  async function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (searchTimerRef.current) {
      clearTimeout(searchTimerRef.current);
      searchTimerRef.current = null;
    }
    const q = searchText.trim();
    if (q.length < 2) {
      searchAbortRef.current?.abort();
      setSearchResults([]);
      setSearching(false);
      return;
    }
    await runSearch(q);
  }

  function handleClearSearch() {
    if (searchTimerRef.current) {
      clearTimeout(searchTimerRef.current);
      searchTimerRef.current = null;
    }
    searchAbortRef.current?.abort();
    setSearchText("");
    setSearchResults([]);
    setSearchDone(false);
    setHighlightedIdx(-1);
    setSearching(false);
  }

  function handleSelectSearchItem(item: ClientLocationSearchItem) {
    if (searchTimerRef.current) {
      clearTimeout(searchTimerRef.current);
      searchTimerRef.current = null;
    }
    searchAbortRef.current?.abort();
    reverseAbortRef.current?.abort();
    if (reverseTimerRef.current) clearTimeout(reverseTimerRef.current);
    setResolving(false);
    setSearching(false);
    setSearchDone(false);
    setHighlightedIdx(-1);
    setGpsError(null);
    setSearchText("");
    setSearchResults([]);
    setCoords({ lat: item.lat, lng: item.lng });
    setResolvedLabel(item.label);
  }

  const finalLabel = resolvedLabel.trim() || formatCoordsFallback(coords.lat, coords.lng);

  return (
    <ModalFrame
      titleId="location-map-picker-title"
      size="lg"
      zIndexClass="z-[60]"
      onClose={onClose}
    >
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-paper)] px-5 py-3.5">
        <h2
          id="location-map-picker-title"
          className="text-base font-bold text-[var(--ink-primary)]"
        >
          Chọn vị trí
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng bản đồ chọn vị trí"
          className="flex h-10 w-10 items-center justify-center rounded-xl text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain px-5 py-3.5">
        <div className="relative z-20">
          <form
            onSubmit={(e) => {
              if (highlightedIdx >= 0 && searchResults[highlightedIdx]) {
                e.preventDefault();
                handleSelectSearchItem(searchResults[highlightedIdx]);
                return;
              }
              void handleSearchSubmit(e);
            }}
          >
            <div className="relative">
              <label htmlFor="map-search-input" className="sr-only">
                Tìm kiếm địa điểm trên bản đồ
              </label>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]"
                aria-hidden="true"
              />
              <input
                id="map-search-input"
                type="text"
                enterKeyHint="search"
                role="combobox"
                aria-expanded={searchResults.length > 0}
                aria-autocomplete="list"
                aria-controls="map-search-listbox"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                onKeyDown={(e) => {
                  if (searchResults.length === 0) return;
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setHighlightedIdx((prev) => (prev + 1) % searchResults.length);
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setHighlightedIdx((prev) =>
                      prev <= 0 ? searchResults.length - 1 : prev - 1,
                    );
                  }
                }}
                placeholder="Tìm tên đường, khu vực, địa danh..."
                className="h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] pl-9 pr-11 text-base text-[var(--ink-primary)] sm:text-sm"
              />
              {searching ? (
                <Loader2
                  className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-[var(--ink-muted)]"
                  aria-hidden="true"
                />
              ) : searchText.length > 0 ? (
                <button
                  type="button"
                  onClick={handleClearSearch}
                  aria-label="Xóa từ khóa tìm kiếm"
                  className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </form>

          {searchResults.length > 0 ? (
            <ul
              id="map-search-listbox"
              role="listbox"
              aria-label="Kết quả tìm kiếm địa điểm"
              className="absolute left-0 right-0 top-full z-20 mt-1.5 max-h-48 overflow-y-auto rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-1 shadow-lg"
            >
              {searchResults.map((item, idx) => (
                <li
                  key={item.id}
                  role="option"
                  aria-selected={idx === highlightedIdx}
                >
                  <button
                    type="button"
                    onClick={() => handleSelectSearchItem(item)}
                    className={`flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-[var(--bg-subtle)] ${
                      idx === highlightedIdx ? "bg-[var(--bg-subtle)]" : ""
                    }`}
                  >
                    <MapPin
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent-brick)]"
                      aria-hidden="true"
                    />
                    <span className="min-w-0">
                      <span className="block truncate text-xs font-semibold text-[var(--ink-primary)]">
                        {item.label}
                      </span>
                      {item.sublabel && (
                        <span className="block truncate text-[11px] text-[var(--ink-muted)]">
                          {item.sublabel}
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            searchDone &&
            !searching &&
            searchText.trim().length >= 2 && (
              <p
                role="status"
                className="mt-1.5 text-xs text-[var(--ink-muted)]"
              >
                Không tìm thấy địa điểm phù hợp. Bạn có thể chạm trực tiếp bản đồ.
              </p>
            )
          )}
        </div>

        <p className="text-xs text-[var(--ink-muted)]">
          Chạm bản đồ hoặc kéo ghim để chọn vị trí chính xác.
        </p>

        <div className="relative overflow-hidden rounded-xl border border-[var(--border-paper)]">
          <LeafletMapCanvas
            centerLat={coords.lat}
            centerLng={coords.lng}
            pinLat={coords.lat}
            pinLng={coords.lng}
            draggablePin
            interactivePick
            onPickPoint={handlePickPoint}
            ariaLabel="Bản đồ chọn vị trí"
            className="h-[300px] w-full sm:h-[360px]"
          />

          <button
            type="button"
            disabled={locating}
            onClick={handleSnapToGps}
            title="Về vị trí GPS hiện tại"
            aria-label="Về vị trí GPS hiện tại"
            className="absolute right-2.5 top-2.5 z-[5] flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--accent-brick)] shadow-[0_4px_12px_rgba(0,0,0,0.16)] hover:bg-[var(--bg-subtle)] disabled:opacity-60"
          >
            {locating ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <LocateFixed className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>

        {gpsError && (
          <p role="alert" className="text-xs font-medium text-[var(--status-warning)]">
            {gpsError}
          </p>
        )}
      </div>

      <footer className="shrink-0 space-y-3 border-t border-[var(--border-paper)] bg-[var(--bg-surface)] px-5 py-4">
        <div className="flex items-start gap-2">
          <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-brick)]" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            {resolving ? (
              <span className="inline-flex items-center gap-1.5 text-sm text-[var(--ink-secondary)]">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                Đang lấy tên địa chỉ...
              </span>
            ) : (
              <p className="line-clamp-2 text-sm font-medium leading-snug text-[var(--ink-primary)]">
                {finalLabel}
              </p>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:flex sm:items-center sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 rounded-xl border border-[var(--border-strong)] px-4 text-sm font-semibold text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
          >
            Hủy
          </button>
          <button
            type="button"
            disabled={resolving}
            onClick={() => {
              onConfirm({
                lat: coords.lat,
                lng: coords.lng,
                label: finalLabel,
              });
              onClose();
            }}
            className="min-h-11 rounded-xl bg-[var(--accent-brick-solid)] px-5 text-sm font-semibold text-white hover:bg-[var(--accent-brick-solid-hover)] disabled:opacity-60"
          >
            {resolving ? "Đang xác định..." : "Xác nhận vị trí"}
          </button>
        </div>
      </footer>
    </ModalFrame>
  );
}


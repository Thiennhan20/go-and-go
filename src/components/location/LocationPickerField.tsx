"use client";

import { Loader2, LocateFixed, Map as MapIcon, MapPin, Pencil, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  checkGeolocationPermission,
  formatAccuracyBadge,
  formatAccuracyWarning,
  formatCoordsFallback,
  type GeolocationFailureReason,
  requestCurrentPosition,
  reverseGeocodeClient,
} from "@/lib/client/geolocation";

const LocationMapPickerModal = dynamic(
  () => import("./LocationMapPickerModal").then((m) => m.LocationMapPickerModal),
  { ssr: false },
);
const ManualAddressModal = dynamic(
  () => import("./ManualAddressModal").then((m) => m.ManualAddressModal),
  { ssr: false },
);

export interface LocationFieldValue {
  label: string;
  lat: number | null;
  lng: number | null;
}

interface LocationPickerFieldProps {
  title: string;
  required?: boolean;
  openSignal: boolean;
  autoLocateOnOpen?: boolean;
  allowClear?: boolean;
  disabled?: boolean;
  value: LocationFieldValue;
  onChange: (next: LocationFieldValue) => void;
}

function mapFailureHint(reason: GeolocationFailureReason): string {
  switch (reason) {
    case "unsupported":
      return "Trình duyệt chưa hỗ trợ GPS. Bạn hãy chọn trên bản đồ hoặc nhập địa chỉ.";
    case "denied":
      return "Bạn chưa cấp quyền vị trí. Hãy chọn trực tiếp trên bản đồ hoặc nhập địa chỉ.";
    case "timeout":
      return "Định vị GPS hơi chậm. Bạn có thể thử lại, chọn trên bản đồ hoặc nhập địa chỉ.";
    case "unavailable":
      return "Chưa xác định được vị trí GPS. Bạn hãy chọn trên bản đồ hoặc nhập địa chỉ.";
  }
}

export function LocationPickerField({
  title,
  required = false,
  openSignal,
  autoLocateOnOpen = true,
  allowClear = false,
  disabled = false,
  value,
  onChange,
}: LocationPickerFieldProps) {
  const [locating, setLocating] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const [accuracyWarning, setAccuracyWarning] = useState<string | null>(null);
  const [source, setSource] = useState<"gps" | "map" | "manual" | null>(null);
  const [mapOpen, setMapOpen] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);

  const prevOpenRef = useRef(false);
  const requestSeqRef = useRef(0);
  const gpsAbortRef = useRef<AbortController | null>(null);
  const onChangeRef = useRef(onChange);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    return () => {
      gpsAbortRef.current?.abort();
      gpsAbortRef.current = null;
    };
  }, []);

  const runAutoLocate = useCallback(async (silentIfDenied: boolean) => {
    gpsAbortRef.current?.abort();
    const controller = new AbortController();
    gpsAbortRef.current = controller;
    const seq = ++requestSeqRef.current;
    setHint(null);
    setAccuracy(null);
    setAccuracyWarning(null);

    if (silentIfDenied) {
      const perm = await checkGeolocationPermission();
      if (seq !== requestSeqRef.current) return;
      if (perm === "denied") {
        setHint(mapFailureHint("denied"));
        return;
      }
    }

    setLocating(true);
    const pos = await requestCurrentPosition(undefined, controller.signal);
    if (seq !== requestSeqRef.current) return;

    if (!pos.ok) {
      setLocating(false);
      setHint(mapFailureHint(pos.reason));
      return;
    }

    const fallbackLabel = formatCoordsFallback(pos.lat, pos.lng);
    setSource("gps");
    setAccuracy(pos.accuracy);
    setAccuracyWarning(formatAccuracyWarning(pos.accuracy));
    onChangeRef.current({
      label: fallbackLabel,
      lat: pos.lat,
      lng: pos.lng,
    });

    const resolved = await reverseGeocodeClient(pos.lat, pos.lng, controller.signal);
    if (seq !== requestSeqRef.current) return;

    if (resolved) {
      onChangeRef.current({
        label: resolved,
        lat: pos.lat,
        lng: pos.lng,
      });
    }
    setLocating(false);
  }, []);

  useEffect(() => {
    const justOpened = openSignal && !prevOpenRef.current;
    prevOpenRef.current = openSignal;

    if (!openSignal) {
      gpsAbortRef.current?.abort();
      gpsAbortRef.current = null;
      requestSeqRef.current += 1;
      setLocating(false);
      setHint(null);
      setAccuracy(null);
      setAccuracyWarning(null);
      setSource(null);
      setMapOpen(false);
      setManualOpen(false);
      return;
    }

    if (justOpened && autoLocateOnOpen && !value.label.trim() && value.lat == null) {
      void runAutoLocate(true);
    }
  }, [openSignal, autoLocateOnOpen, value.label, value.lat, runAutoLocate]);

  const hasCoords = value.lat != null && value.lng != null;
  const hasLocation = Boolean(value.label.trim() || hasCoords);
  const displayLabel =
    value.label.trim() ||
    (hasCoords ? formatCoordsFallback(value.lat!, value.lng!) : "");

  const accuracyBadge = source === "gps" ? formatAccuracyBadge(accuracy) : null;
  const statusText = locating
    ? "Đang cập nhật tên địa chỉ..."
    : !hasCoords
      ? "Địa chỉ nhập thủ công"
      : source === "gps"
        ? accuracyBadge
          ? `Đã định vị GPS (${accuracyBadge})`
          : "Đã định vị GPS"
        : source === "map"
          ? "Đã chọn trên bản đồ"
          : source === "manual"
            ? "Địa chỉ tùy chỉnh · Có tọa độ bản đồ"
            : "Đã định vị chính xác";

  return (
    <>
      <div className="space-y-2.5 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--ink-primary)]">
            <MapPin className="h-4 w-4 text-[var(--accent-brick)]" aria-hidden="true" />
            <span>
              {title}
              {required && <span className="text-[var(--accent-brick)]"> *</span>}
            </span>
          </span>

          {allowClear && hasLocation && !disabled && (
            <button
              type="button"
              onClick={() => {
                gpsAbortRef.current?.abort();
                gpsAbortRef.current = null;
                requestSeqRef.current += 1;
                setLocating(false);
                setHint(null);
                setAccuracy(null);
                setAccuracyWarning(null);
                setSource(null);
                onChange({ label: "", lat: null, lng: null });
              }}
              aria-label="Xóa vị trí đã chọn"
              title="Xóa vị trí"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        {locating && !hasLocation ? (
          <div className="flex items-center gap-2 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-surface)] px-3 py-2.5 text-xs font-medium text-[var(--ink-secondary)]">
            <Loader2 className="h-4 w-4 animate-spin text-[var(--accent-brick)]" aria-hidden="true" />
            <span>Đang tự động xác định vị trí của bạn...</span>
          </div>
        ) : hasLocation ? (
          <div className="rounded-xl border border-[var(--border-paper)] bg-[var(--bg-surface)] px-3 py-2.5">
            <p className="text-sm font-medium text-[var(--ink-primary)]">{displayLabel}</p>
            <p className="mt-0.5 text-[11px] font-medium text-[var(--ink-muted)]">
              {statusText}
            </p>
          </div>
        ) : (
          <p className="text-xs text-[var(--ink-secondary)]">
            Chưa có vị trí. Bạn có thể chọn trên bản đồ hoặc nhập địa chỉ.
          </p>
        )}

        {accuracyWarning && (
          <p
            role="status"
            aria-live="polite"
            className="text-xs font-medium text-[var(--status-warning)]"
          >
            {accuracyWarning}
          </p>
        )}

        {hint && (
          <p
            role="status"
            aria-live="polite"
            className="text-xs font-medium text-[var(--status-warning)]"
          >
            {hint}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={disabled}
            onClick={() => setMapOpen(true)}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-60"
          >
            <MapIcon className="h-3.5 w-3.5 text-[var(--accent-brick)]" aria-hidden="true" />
            <span>Chọn trên bản đồ</span>
          </button>

          <button
            type="button"
            disabled={disabled || locating}
            onClick={() => void runAutoLocate(false)}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-[var(--status-finalized-soft)] px-3 text-xs font-semibold text-[var(--status-finalized)] hover:opacity-90 disabled:opacity-60"
          >
            {locating ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <LocateFixed className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{locating ? "Đang lấy GPS..." : hasLocation ? "Lấy lại GPS" : "Lấy vị trí GPS"}</span>
          </button>

          <button
            type="button"
            disabled={disabled}
            onClick={() => setManualOpen(true)}
            className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-[var(--border-paper)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] disabled:opacity-60"
          >
            <Pencil className="h-3 w-3" aria-hidden="true" />
            <span>{hasLocation ? "Nhập địa chỉ khác" : "Nhập địa chỉ"}</span>
          </button>
        </div>
      </div>

      <LocationMapPickerModal
        open={mapOpen}
        initialLat={value.lat}
        initialLng={value.lng}
        initialLabel={value.label}
        onClose={() => setMapOpen(false)}
        onConfirm={(picked) => {
          gpsAbortRef.current?.abort();
          gpsAbortRef.current = null;
          requestSeqRef.current += 1;
          setLocating(false);
          setHint(null);
          setAccuracy(null);
          setAccuracyWarning(null);
          setSource("map");
          onChange({
            label: picked.label,
            lat: picked.lat,
            lng: picked.lng,
          });
        }}
      />

      <ManualAddressModal
        open={manualOpen}
        initialLabel={value.label}
        hasCoords={hasCoords}
        onClose={() => setManualOpen(false)}
        onSave={({ label, keepCoords }) => {
          gpsAbortRef.current?.abort();
          gpsAbortRef.current = null;
          requestSeqRef.current += 1;
          setLocating(false);
          setHint(null);
          setAccuracy(null);
          setAccuracyWarning(null);
          setSource("manual");
          onChange({
            label,
            lat: keepCoords ? value.lat : null,
            lng: keepCoords ? value.lng : null,
          });
        }}
      />
    </>
  );
}

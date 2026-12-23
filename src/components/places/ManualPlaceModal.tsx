"use client";

import { PlusCircle, X } from "lucide-react";
import { useEffect, useState } from "react";
import { LocationPickerField } from "@/components/location/LocationPickerField";
import { ModalFrame } from "@/components/ui/ModalFrame";
import { useBodyScrollLock } from "@/lib/client/use-body-scroll-lock";
import { ALL_PLACE_CATEGORIES } from "@/lib/domain/places-categories";
import type { PlaceCategory } from "@/lib/domain/types";

interface ManualPlaceModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (input: {
    manualName: string;
    manualAddress: string;
    category: PlaceCategory;
    lat: number | null;
    lng: number | null;
  }) => Promise<void>;
  submitLabel?: string;
}

export function ManualPlaceModal({
  open,
  onClose,
  onSubmit,
  submitLabel = "Đề xuất địa điểm",
}: ManualPlaceModalProps) {
  const [name, setName] = useState("");
  const [locationValue, setLocationValue] = useState<{
    label: string;
    lat: number | null;
    lng: number | null;
  }>({ label: "", lat: null, lng: null });
  const [category, setCategory] = useState<PlaceCategory>("restaurant");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useBodyScrollLock(open);

  useEffect(() => {
    if (!open) {
      setName("");
      setLocationValue({ label: "", lat: null, lng: null });
      setCategory("restaurant");
      setSubmitting(false);
      setError(null);
    }
  }, [open]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError("Vui lòng nhập tên địa điểm.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({
        manualName: name.trim(),
        manualAddress: locationValue.label.trim(),
        category,
        lat: locationValue.lat,
        lng: locationValue.lng,
      });
      setName("");
      setLocationValue({ label: "", lat: null, lng: null });
      setCategory("restaurant");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể thêm địa điểm lúc này.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ModalFrame
      titleId="manual-place-title"
      onClose={onClose}
      disableDismiss={submitting}
    >
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-paper)] px-5 py-3.5">
        <div className="min-w-0">
          <h2 id="manual-place-title" className="text-lg font-bold text-[var(--ink-primary)]">
            Đề xuất địa điểm
          </h2>
          <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
            Nhập tên địa điểm và chọn vị trí (tùy chọn) để cả nhóm cùng bình chọn.
          </p>
        </div>
        <button
          type="button"
          disabled={submitting}
          onClick={onClose}
          aria-label="Đóng"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] disabled:opacity-50"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="manual-place-name"
              className="block text-sm font-semibold text-[var(--ink-primary)]"
            >
              Tên địa điểm <span className="text-[var(--accent-brick)]">*</span>
            </label>
            <input
              id="manual-place-name"
              type="text"
              required
              autoFocus
              maxLength={120}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError(null);
              }}
              placeholder="Ví dụ: Bún bò Cô Ba, CGV Landmark, Hồ bơi..."
              className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-base text-[var(--ink-primary)] sm:text-sm"
            />
          </div>

          <div>
            <span className="block text-sm font-semibold text-[var(--ink-primary)]">
              Loại địa điểm
            </span>
            <div className="mt-1.5 flex flex-wrap gap-2">
              {ALL_PLACE_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  aria-pressed={category === cat.id}
                  onClick={() => setCategory(cat.id)}
                  className={`min-h-10 rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                    category === cat.id
                      ? "border-[var(--ink-primary)] bg-[var(--ink-primary)] text-[var(--bg-paper)]"
                      : "border-[var(--border-paper)] bg-[var(--bg-paper)] text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          </div>

          <LocationPickerField
            title="Vị trí địa điểm (tùy chọn)"
            openSignal={open}
            autoLocateOnOpen={false}
            allowClear
            disabled={submitting}
            value={locationValue}
            onChange={setLocationValue}
          />

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] px-3.5 py-2.5 text-sm text-[var(--status-danger)]"
            >
              {error}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5 border-t border-[var(--border-paper)] pt-4 sm:flex sm:items-center sm:justify-end">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="min-h-11 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-4 text-sm font-semibold text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent-brick-solid)] px-5 text-sm font-semibold text-white hover:bg-[var(--accent-brick-solid-hover)] disabled:opacity-60"
            >
              <PlusCircle className="h-4 w-4" aria-hidden="true" />
              <span>{submitting ? "Đang lưu..." : submitLabel}</span>
            </button>
          </div>
        </form>
      </div>
    </ModalFrame>
  );
}

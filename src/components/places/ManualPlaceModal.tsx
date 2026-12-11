"use client";

import { PlusCircle, X } from "lucide-react";
import { useState } from "react";
import { ModalFrame } from "@/components/ui/ModalFrame";
import { useBodyScrollLock } from "@/lib/client/use-body-scroll-lock";
import { FILTERABLE_CATEGORIES } from "@/lib/domain/places-categories";
import type { PlaceCategory } from "@/lib/domain/types";

interface ManualPlaceModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (input: {
    manualName: string;
    manualAddress: string;
    category: PlaceCategory;
  }) => Promise<void>;
  submitLabel?: string;
}

export function ManualPlaceModal({
  open,
  onClose,
  onSubmit,
  submitLabel = "Thêm và đề xuất vào kèo",
}: ManualPlaceModalProps) {
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [category, setCategory] = useState<PlaceCategory>("restaurant");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useBodyScrollLock(open);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError("Vui lòng nhập tên quán.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({
        manualName: name.trim(),
        manualAddress: address.trim(),
        category,
      });
      setName("");
      setAddress("");
      setCategory("restaurant");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể thêm quán lúc này.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ModalFrame titleId="manual-place-title">
      <header className="modal-header">
        <div>
          <h2 id="manual-place-title" className="text-lg font-bold text-[var(--ink-primary)]">
            Thêm quán thủ công
          </h2>
          <p className="mt-0.5 text-sm text-[var(--ink-secondary)]">
            Dùng khi quán chưa có trên bản đồ hoặc nhóm muốn nhập nhanh quán quen.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng"
          className="flex min-h-10 min-w-10 items-center justify-center rounded-xl text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </header>
      <div className="modal-content overflow-y-auto">
        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          <div>
            <label
              htmlFor="manual-place-name"
              className="block text-sm font-semibold text-[var(--ink-primary)]"
            >
              Tên quán <span className="text-[var(--accent-brick)]">*</span>
            </label>
            <input
              id="manual-place-name"
              type="text"
              required
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ví dụ: Bún Bò Huế Cô Ba"
              className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-base text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] sm:text-sm"
            />
          </div>

          <div>
            <label
              htmlFor="manual-place-address"
              className="block text-sm font-semibold text-[var(--ink-primary)]"
            >
              Địa chỉ hoặc ghi chú vị trí (tùy chọn)
            </label>
            <input
              id="manual-place-address"
              type="text"
              maxLength={200}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Ví dụ: 25 Hồ Tùng Mậu, Quận 1"
              className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-base text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] sm:text-sm"
            />
          </div>

          <div>
            <span className="block text-sm font-semibold text-[var(--ink-primary)]">
              Loại địa điểm
            </span>
            <div className="mt-1.5 flex flex-wrap gap-2">
              {FILTERABLE_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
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

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] px-3.5 py-2.5 text-sm text-[var(--status-danger)]"
            >
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-11 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] px-4 text-sm font-semibold text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[var(--accent-brick)] px-5 text-sm font-semibold text-white hover:bg-[var(--accent-brick-hover)] disabled:opacity-60"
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


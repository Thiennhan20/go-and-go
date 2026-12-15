"use client";

import { MapPin, X } from "lucide-react";
import { useEffect, useState } from "react";
import { ModalFrame } from "@/components/ui/ModalFrame";
import { useBodyScrollLock } from "@/lib/client/use-body-scroll-lock";

interface ManualAddressModalProps {
  open: boolean;
  title?: string;
  initialLabel: string;
  hasCoords: boolean;
  onClose: () => void;
  onSave: (input: { label: string; keepCoords: boolean }) => void;
}

export function ManualAddressModal({
  open,
  title = "Nhập địa chỉ thủ công",
  initialLabel,
  hasCoords,
  onClose,
  onSave,
}: ManualAddressModalProps) {
  const [label, setLabel] = useState(initialLabel);
  const [keepCoords, setKeepCoords] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useBodyScrollLock(open);

  useEffect(() => {
    if (open) {
      setLabel(initialLabel);
      setKeepCoords(true);
      setError(null);
    }
  }, [open, initialLabel]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = label.trim();
    if (!trimmed) {
      setError("Vui lòng nhập tên quán, địa chỉ hoặc ghi chú điểm hẹn.");
      return;
    }
    onSave({ label: trimmed, keepCoords });
    onClose();
  }

  return (
    <ModalFrame
      titleId="manual-address-modal-title"
      size="md"
      zIndexClass="z-[60]"
      onBackdropClick={onClose}
    >
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-paper)] px-5 py-3.5">
        <h2
          id="manual-address-modal-title"
          className="inline-flex items-center gap-2 text-base font-bold text-[var(--ink-primary)]"
        >
          <MapPin className="h-4 w-4 text-[var(--accent-brick)]" aria-hidden="true" />
          <span>{title}</span>
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng hộp thoại nhập địa chỉ"
          className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </header>

      <form
        onSubmit={handleSubmit}
        className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4"
      >
        <div>
          <label
            htmlFor="manual-address-input"
            className="block text-sm font-semibold text-[var(--ink-primary)]"
          >
            Địa chỉ hoặc tên địa điểm
          </label>
          <input
            id="manual-address-input"
            type="text"
            autoFocus
            maxLength={160}
            value={label}
            onChange={(e) => {
              setLabel(e.target.value);
              if (error) setError(null);
            }}
            placeholder="Ví dụ: Bún bò Cô Ba, 25 Lê Lợi, Quận 1..."
            className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3.5 text-base text-[var(--ink-primary)] focus:border-[var(--accent-brick)] focus:outline-none sm:text-sm"
          />
          <p className="mt-1 text-xs text-[var(--ink-muted)]">
            Dùng khi quán nhỏ trong hẻm chưa có trên bản đồ hoặc muốn ghi chú tên gọi riêng.
          </p>
        </div>

        {hasCoords && (
          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] p-3 text-xs text-[var(--ink-secondary)]">
            <input
              type="checkbox"
              checked={keepCoords}
              onChange={(e) => setKeepCoords(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[var(--accent-brick)]"
            />
            <span>Giữ nguyên tọa độ GPS / bản đồ đang chọn (chỉ đổi tên địa chỉ hiển thị).</span>
          </label>
        )}

        {error && (
          <p role="alert" className="text-xs font-medium text-[var(--status-danger)]">
            {error}
          </p>
        )}

        <div className="grid grid-cols-2 gap-2.5 border-t border-[var(--border-paper)] pt-4 sm:flex sm:items-center sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            className="min-h-10 rounded-xl border border-[var(--border-strong)] px-4 text-sm font-semibold text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={!label.trim()}
            className="min-h-10 rounded-xl bg-[var(--accent-brick)] px-5 text-sm font-semibold text-white hover:bg-[var(--accent-brick-hover)] disabled:opacity-50"
          >
            Lưu địa chỉ
          </button>
        </div>
      </form>
    </ModalFrame>
  );
}


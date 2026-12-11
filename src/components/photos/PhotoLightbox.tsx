"use client";

import { ChevronLeft, ChevronRight, ExternalLink, Heart, MapPin, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useBodyScrollLock } from "@/lib/client/use-body-scroll-lock";
import { formatVietnamTime } from "@/lib/domain/timezone";
import type { LunchPhoto } from "@/lib/domain/types";

interface PhotoLightboxProps {
  photos: LunchPhoto[];
  activeIndex: number | null;
  onClose: () => void;
  onChangeIndex: (index: number) => void;
  onDelete: (photoId: string) => Promise<void>;
  onToggleLike?: (photoId: string) => Promise<void>;
}

export function PhotoLightbox({
  photos,
  activeIndex,
  onClose,
  onChangeIndex,
  onDelete,
  onToggleLike,
}: PhotoLightboxProps) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  useBodyScrollLock(activeIndex !== null);

  const photo = activeIndex !== null ? photos[activeIndex] ?? null : null;

  useEffect(() => {
    setConfirmingDelete(false);
    setDeleting(false);
  }, [activeIndex]);

  useEffect(() => {
    if (activeIndex === null) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft" && activeIndex > 0) onChangeIndex(activeIndex - 1);
      if (e.key === "ArrowRight" && activeIndex < photos.length - 1)
        onChangeIndex(activeIndex + 1);
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [activeIndex, photos.length, onClose, onChangeIndex]);

  if (!photo || activeIndex === null) return null;

  async function handleConfirmDelete() {
    if (!photo) return;
    setDeleting(true);
    try {
      await onDelete(photo.id);
      onClose();
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Xem ảnh lớn"
      className="fixed inset-0 z-50 flex flex-col bg-black/90 text-white"
    >
      <div className="flex items-center justify-between gap-3 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold">{photo.uploadedByName}</div>
          <div className="text-xs text-white/70 tabular-nums">
            Đăng lúc {formatVietnamTime(photo.createdAt)} · {activeIndex + 1}/{photos.length}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {onToggleLike && (
            <button
              type="button"
              onClick={() => void onToggleLike(photo.id)}
              className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition-colors ${
                photo.likedByMe
                  ? "bg-rose-500/90 text-white hover:bg-rose-500"
                  : "bg-white/10 text-white hover:bg-white/20"
              }`}
            >
              <Heart
                className={`h-4 w-4 ${photo.likedByMe ? "fill-current" : ""}`}
                aria-hidden="true"
              />
              <span className="tabular-nums">{photo.likeCount}</span>
            </button>
          )}
          {photo.canDelete && !confirmingDelete && (
            <button
              type="button"
              onClick={() => setConfirmingDelete(true)}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-white/10 px-3 text-xs font-semibold text-red-200 hover:bg-red-600/80 hover:text-white"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              <span>Xóa ảnh</span>
            </button>
          )}
          {photo.canDelete && confirmingDelete && (
            <div className="flex items-center gap-1.5 rounded-xl bg-red-950/90 px-2.5 py-1">
              <span className="text-xs text-red-100">Xác nhận xóa?</span>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="min-h-8 rounded-lg bg-red-600 px-2.5 text-xs font-semibold text-white hover:bg-red-500"
              >
                {deleting ? "Đang xóa..." : "Xóa"}
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmingDelete(false)}
                className="min-h-8 rounded-lg bg-white/15 px-2.5 text-xs font-semibold text-white"
              >
                Hủy
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng xem ảnh"
            className="flex min-h-10 min-w-10 items-center justify-center rounded-xl bg-white/10 hover:bg-white/20"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div
        className="relative flex flex-1 touch-pan-y items-center justify-center overflow-hidden px-4 py-2"
        onTouchStart={(e) => {
          const touch = e.touches[0];
          if (touch) {
            touchStartRef.current = { x: touch.clientX, y: touch.clientY };
          }
        }}
        onTouchEnd={(e) => {
          const start = touchStartRef.current;
          touchStartRef.current = null;
          const touch = e.changedTouches[0];
          if (!start || !touch) return;
          const dx = touch.clientX - start.x;
          const dy = touch.clientY - start.y;
          if (Math.abs(dx) < 48 || Math.abs(dx) <= Math.abs(dy)) return;
          if (dx < 0 && activeIndex < photos.length - 1) {
            onChangeIndex(activeIndex + 1);
          } else if (dx > 0 && activeIndex > 0) {
            onChangeIndex(activeIndex - 1);
          }
        }}
      >
        {activeIndex > 0 && (
          <button
            type="button"
            aria-label="Ảnh trước"
            onClick={() => onChangeIndex(activeIndex - 1)}
            className="absolute left-3 z-10 flex min-h-11 min-w-11 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80"
          >
            <ChevronLeft className="h-6 w-6" aria-hidden="true" />
          </button>
        )}

        <img
          src={photo.signedUrl}
          alt={photo.caption || `Ảnh do ${photo.uploadedByName} đăng`}
          decoding="async"
          className="max-h-[75dvh] max-w-full rounded-xl object-contain"
        />

        {activeIndex < photos.length - 1 && (
          <button
            type="button"
            aria-label="Ảnh tiếp theo"
            onClick={() => onChangeIndex(activeIndex + 1)}
            className="absolute right-3 z-10 flex min-h-11 min-w-11 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80"
          >
            <ChevronRight className="h-6 w-6" aria-hidden="true" />
          </button>
        )}
      </div>

      {(photo.caption || photo.locationLabel) && (
        <div className="space-y-1 border-t border-white/10 bg-black/60 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-center text-sm text-white/90">
          {photo.caption && <p>{photo.caption}</p>}
          {photo.locationLabel && (
            <div className="inline-flex flex-wrap items-center justify-center gap-2 text-xs text-emerald-300">
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                {photo.locationLabel}
              </span>
              {photo.googleMapsUrl && (
                <a
                  href={photo.googleMapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 underline"
                >
                  <span>Mở Google Maps</span>
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

"use client";

import {
  ChevronLeft,
  ChevronRight,
  Download,
  Film,
  Flag,
  Heart,
  ImageOff,
  Loader2,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useBodyScrollLock } from "@/lib/client/use-body-scroll-lock";
import { getExtensionForMediaMime, isVideoMime } from "@/lib/domain/media";
import { formatVietnamSmartTimestamp } from "@/lib/domain/timezone";
import type { LunchPhoto } from "@/lib/domain/types";

interface PhotoLightboxProps {
  photos: LunchPhoto[];
  activeIndex: number | null;
  activePhotoId?: string | null;
  currentUserId?: string | null;
  onClose: () => void;
  onChangeIndex: (index: number) => void;
  onChangePhotoId?: (photoId: string) => void;
  onDelete: (photoId: string) => Promise<void>;
  onToggleLike?: (photoId: string) => Promise<void>;
  onReport?: (photo: LunchPhoto) => void;
}

export function PhotoLightbox({
  photos,
  activeIndex,
  activePhotoId = null,
  currentUserId = null,
  onClose,
  onChangeIndex,
  onChangePhotoId,
  onDelete,
  onToggleLike,
  onReport,
}: PhotoLightboxProps) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [imgSrc, setImgSrc] = useState("");
  const [imgLoading, setImgLoading] = useState(true);
  const [imgFailed, setImgFailed] = useState(false);
  const [retryingImg, setRetryingImg] = useState(false);
  const [videoRefreshAttempted, setVideoRefreshAttempted] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const onCloseRef = useRef(onClose);
  const onChangeIndexRef = useRef(onChangeIndex);
  const onChangePhotoIdRef = useRef(onChangePhotoId);
  onCloseRef.current = onClose;
  onChangeIndexRef.current = onChangeIndex;
  onChangePhotoIdRef.current = onChangePhotoId;

  const resolvedIndex =
    activePhotoId !== null
      ? photos.findIndex((p) => p.id === activePhotoId)
      : activeIndex !== null
        ? activeIndex
        : -1;
  const photo = resolvedIndex >= 0 ? photos[resolvedIndex] ?? null : null;
  const isOpen = photo !== null;
  useBodyScrollLock(isOpen);

  const photoId = photo?.id ?? null;
  const photoSignedUrl = photo?.signedUrl ?? null;
  const photoCanDelete = Boolean(photo?.canDelete);
  const isVideo = Boolean(photo && (photo.mediaType === "video" || isVideoMime(photo.mimeType)));

  useEffect(() => {
    if (confirmingDelete && !photoCanDelete) {
      setConfirmingDelete(false);
    }
  }, [confirmingDelete, photoCanDelete]);

  useEffect(() => {
    const videoEl = videoRef.current;
    setConfirmingDelete(false);
    setDeleting(false);
    setDeleteError(null);
    setVideoRefreshAttempted(false);
    if (photoId && photoSignedUrl) {
      setImgSrc(photoSignedUrl);
      setImgFailed(false);
      if (isVideo) {
        setImgLoading(false);
      } else {
        const el = imgRef.current;
        const ready =
          Boolean(el) && el!.src === photoSignedUrl && el!.complete && el!.naturalWidth > 0;
        setImgLoading(!ready);
      }
    }
    return () => {
      try {
        videoEl?.pause();
      } catch {
        // Ignore
      }
    };
  }, [resolvedIndex, photoId, photoSignedUrl, isVideo]);

  useEffect(() => {
    if (!isOpen) return;
    const prevFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeBtnRef.current?.focus({ preventScroll: true });

    return () => {
      if (prevFocused && prevFocused.isConnected) {
        prevFocused.focus({ preventScroll: true });
      }
    };
  }, [isOpen]);

  useEffect(() => {
    if (resolvedIndex < 0 || !isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
      if (e.key === "ArrowLeft" && resolvedIndex > 0) {
        const nextIdx = resolvedIndex - 1;
        onChangeIndexRef.current(nextIdx);
        const nextPhoto = photos[nextIdx];
        if (nextPhoto) onChangePhotoIdRef.current?.(nextPhoto.id);
      }
      if (e.key === "ArrowRight" && resolvedIndex < photos.length - 1) {
        const nextIdx = resolvedIndex + 1;
        onChangeIndexRef.current(nextIdx);
        const nextPhoto = photos[nextIdx];
        if (nextPhoto) onChangePhotoIdRef.current?.(nextPhoto.id);
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => {
      window.removeEventListener("keydown", handleKey);
    };
  }, [resolvedIndex, isOpen, photos]);

  if (!photo || resolvedIndex < 0) return null;

  const goToIndex = (nextIdx: number) => {
    onChangeIndex(nextIdx);
    const nextPhoto = photos[nextIdx];
    if (nextPhoto) onChangePhotoId?.(nextPhoto.id);
  };

  async function handleConfirmDelete() {
    if (!photo || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await onDelete(photo.id);
      onClose();
    } catch (err) {
      setDeleteError(
        err instanceof TypeError
          ? `Mất kết nối mạng khi xóa ${isVideo ? "video" : "ảnh"}. Vui lòng thử lại.`
          : err instanceof Error
            ? err.message
            : `Không thể xóa ${isVideo ? "video" : "ảnh"}. Vui lòng thử lại.`,
      );
    } finally {
      setDeleting(false);
    }
  }

  async function handleRetryImage() {
    if (!photo || retryingImg) return;
    setRetryingImg(true);
    setImgFailed(false);
    setImgLoading(true);
    try {
      const groupId = (photo as LunchPhoto & { groupId?: string }).groupId;
      if (groupId) {
        const res = await fetch(`/api/groups/${groupId}/photos/${photo.id}/signed-url`);
        if (res.ok) {
          const data = (await res.json()) as { signedUrl?: string };
          if (data.signedUrl) {
            setImgSrc(data.signedUrl);
            return;
          }
        }
      }
      const cacheBust = photo.signedUrl.includes("?") ? "&" : "?";
      setImgSrc(`${photo.signedUrl}${cacheBust}retry=${Date.now()}`);
    } catch {
      setImgFailed(true);
      setImgLoading(false);
    } finally {
      setRetryingImg(false);
    }
  }

  async function handleDownloadPhoto() {
    if (!photo || downloading) return;
    const fallbackUrl = imgSrc || photo.signedUrl;
    if (!fallbackUrl) return;
    setDownloading(true);
    try {
      const groupId = (photo as LunchPhoto & { groupId?: string }).groupId;
      let downloadUrl = fallbackUrl;
      if (groupId) {
        const res = await fetch(
          `/api/groups/${groupId}/photos/${photo.id}/signed-url?download=1`,
          { cache: "no-store" },
        );
        if (res.ok) {
          const data = (await res.json()) as { signedUrl?: string };
          if (data.signedUrl) {
            downloadUrl = data.signedUrl;
          }
        }
      }
      // Stream thẳng từ R2 qua response-content-disposition=attachment (không nạp cả file 100 MB vào RAM).
      const ext = getExtensionForMediaMime(photo.mimeType);
      const link = document.createElement("a");
      link.href = downloadUrl;
      link.download = `di-dau-day-${photo.id.slice(0, 8)}.${ext}`;
      link.rel = "noopener noreferrer";
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch {
      window.open(fallbackUrl, "_blank", "noopener,noreferrer");
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isVideo ? "Xem video" : "Xem khoảnh khắc lớn"}
      className="fixed inset-0 z-50 flex flex-col bg-black/92 text-white"
    >
      <div className="flex items-center justify-between gap-2 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold">{photo.uploadedByName}</div>
          <div suppressHydrationWarning className="text-xs text-white/75 tabular-nums">
            Đăng lúc {formatVietnamSmartTimestamp(photo.createdAt)} · {resolvedIndex + 1}/{photos.length}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {onToggleLike && (
            <button
              type="button"
              aria-label={photo.likedByMe ? "Bỏ thả tim ảnh" : "Thả tim ảnh"}
              aria-pressed={photo.likedByMe}
              onClick={() => void onToggleLike(photo.id)}
              className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition-colors ${
                photo.likedByMe
                  ? "bg-[#be123c] text-white hover:bg-[#9f1239]"
                  : "bg-white/15 text-white hover:bg-white/25"
              }`}
            >
              <Heart
                className={`h-4 w-4 ${photo.likedByMe ? "fill-current" : ""}`}
                aria-hidden="true"
              />
              <span className="tabular-nums">{photo.likeCount}</span>
            </button>
          )}
          <button
            type="button"
            disabled={downloading}
            aria-label={isVideo ? "Tải video về" : "Tải ảnh về"}
            onClick={() => void handleDownloadPhoto()}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-white/15 px-3 text-xs font-semibold text-white hover:bg-white/25 disabled:opacity-60"
          >
            {downloading ? (
              <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
            ) : (
              <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{isVideo ? "Tải video" : "Tải ảnh"}</span>
          </button>
          {onReport && photo.uploadedBy !== currentUserId && (
            <button
              type="button"
              aria-label={isVideo ? "Báo cáo video" : "Báo cáo ảnh"}
              onClick={() => onReport(photo)}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-white/15 px-3 text-xs font-semibold text-amber-200 hover:bg-amber-600 hover:text-white"
            >
              <Flag className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Báo cáo</span>
            </button>
          )}
          {photo.canDelete && (
            <button
              type="button"
              aria-label={confirmingDelete ? "Hủy xóa" : isVideo ? "Xóa video" : "Xóa ảnh"}
              onClick={() => {
                setDeleteError(null);
                setConfirmingDelete((prev) => !prev);
              }}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-white/15 px-3 text-xs font-semibold text-red-200 hover:bg-red-700 hover:text-white"
            >
              <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">{isVideo ? "Xóa video" : "Xóa ảnh"}</span>
            </button>
          )}
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Đóng xem ảnh"
            className="flex min-h-10 min-w-10 items-center justify-center rounded-xl bg-white/15 hover:bg-white/25"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {photo.canDelete && confirmingDelete && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-y border-white/15 bg-red-950/95 px-4 py-2.5">
          <div className="min-w-0 space-y-0.5">
            <p className="text-xs font-semibold text-red-100">
              Xác nhận xóa {isVideo ? "video" : "ảnh"} này?
            </p>
            {deleteError && (
              <p role="alert" className="text-xs text-red-200">
                {deleteError}
              </p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              disabled={deleting}
              onClick={handleConfirmDelete}
              className="min-h-10 rounded-xl bg-[#b92b32] px-3.5 text-xs font-semibold text-white hover:bg-[#9f2228] disabled:opacity-60"
            >
              {deleting ? "Đang xóa..." : "Xác nhận xóa"}
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={() => {
                setDeleteError(null);
                setConfirmingDelete(false);
              }}
              className="min-h-10 rounded-xl bg-white/15 px-3 text-xs font-semibold text-white hover:bg-white/25"
            >
              Hủy
            </button>
          </div>
        </div>
      )}

      <div
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
        className="relative flex flex-1 touch-pan-y items-center justify-center overflow-hidden px-4 py-2"
        onTouchStart={(e) => {
          if (e.target instanceof HTMLVideoElement || (e.target instanceof Element && e.target.closest("video"))) {
            touchStartRef.current = null;
            return;
          }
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
          if (dx < 0 && resolvedIndex < photos.length - 1) {
            goToIndex(resolvedIndex + 1);
          } else if (dx > 0 && resolvedIndex > 0) {
            goToIndex(resolvedIndex - 1);
          }
        }}
      >
        {resolvedIndex > 0 && (
          <button
            type="button"
            aria-label="Ảnh trước"
            onClick={() => goToIndex(resolvedIndex - 1)}
            className="absolute left-3 z-10 flex min-h-11 min-w-11 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80"
          >
            <ChevronLeft className="h-6 w-6" aria-hidden="true" />
          </button>
        )}

        {imgFailed ? (
          <div className="flex max-w-sm flex-col items-center gap-3 rounded-2xl border border-white/15 bg-white/10 px-6 py-8 text-center">
            {isVideo ? (
              <Film className="h-8 w-8 text-white/75" aria-hidden="true" />
            ) : (
              <ImageOff className="h-8 w-8 text-white/75" aria-hidden="true" />
            )}
            <p className="text-sm font-medium text-white/90">
              {isVideo
                ? "Trình duyệt không phát được định dạng video này (hoặc liên kết đã hết hạn)."
                : "Không tải được ảnh gốc"}
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              <button
                type="button"
                disabled={retryingImg}
                onClick={() => void handleRetryImage()}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-white/15 px-4 text-xs font-semibold text-white hover:bg-white/25 disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${retryingImg ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
                <span>{retryingImg ? "Đang tải..." : "Thử lại"}</span>
              </button>
              {isVideo && (
                <button
                  type="button"
                  disabled={downloading}
                  onClick={() => void handleDownloadPhoto()}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--accent-brick-solid)] px-4 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-60"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Tải video về máy</span>
                </button>
              )}
            </div>
          </div>
        ) : isVideo ? (
          <div className="relative flex max-h-[75dvh] w-full max-w-4xl items-center justify-center">
            <video
              key={photo.id}
              ref={videoRef}
              src={imgSrc || photo.signedUrl}
              poster={photo.thumbnailUrl || undefined}
              controls
              autoPlay
              playsInline
              preload="metadata"
              onError={() => {
                if (!videoRefreshAttempted) {
                  setVideoRefreshAttempted(true);
                  void handleRetryImage();
                  return;
                }
                setImgLoading(false);
                setImgFailed(true);
              }}
              className="max-h-[75dvh] max-w-full rounded-xl bg-black object-contain"
            />
          </div>
        ) : (
          <div className="relative flex max-h-[75dvh] max-w-full items-center justify-center">
            {imgLoading && (
              <div
                aria-label="Đang tải ảnh"
                className="flex h-48 w-48 items-center justify-center"
              >
                <Loader2 className="h-7 w-7 animate-spin text-white/80" aria-hidden="true" />
              </div>
            )}
            <img
              ref={imgRef}
              src={imgSrc || photo.signedUrl}
              alt={photo.caption || `Ảnh do ${photo.uploadedByName} đăng`}
              decoding="async"
              onLoad={() => setImgLoading(false)}
              onError={() => {
                setImgLoading(false);
                setImgFailed(true);
              }}
              className={`max-h-[75dvh] max-w-full rounded-xl object-contain transition-opacity duration-200 ${
                imgLoading ? "absolute opacity-0" : "opacity-100"
              }`}
            />
          </div>
        )}

        {resolvedIndex < photos.length - 1 && (
          <button
            type="button"
            aria-label="Ảnh tiếp theo"
            onClick={() => goToIndex(resolvedIndex + 1)}
            className="absolute right-3 z-10 flex min-h-11 min-w-11 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80"
          >
            <ChevronRight className="h-6 w-6" aria-hidden="true" />
          </button>
        )}
      </div>

      {photo.caption && (
        <div className="border-t border-white/10 bg-black/60 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-center text-sm text-white/90">
          <p className="break-words">{photo.caption}</p>
        </div>
      )}
    </div>
  );
}

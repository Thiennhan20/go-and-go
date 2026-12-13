"use client";

import {
  Camera,
  CheckCircle2,
  ImagePlus,
  Loader2,
  LocateFixed,
  MapPin,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ModalFrame } from "@/components/ui/ModalFrame";
import {
  isLikelyImageFile,
  type PreparedPhotoPair,
  preparePhotoPairInBrowser,
} from "@/lib/client/image-compress";
import { uploadPreparedPhoto } from "@/lib/client/photo-uploader";
import { trackEvent } from "@/lib/analytics/client";
import { useBodyScrollLock } from "@/lib/client/use-body-scroll-lock";
import type { LunchPhoto } from "@/lib/domain/types";

interface PhotoUploadSheetProps {
  open: boolean;
  groupId: string;
  pollId: string;
  placeName: string;
  defaultLocationLabel?: string | null;
  defaultLat?: number | null;
  defaultLng?: number | null;
  onClose: () => void;
  onUploaded: (photo: LunchPhoto) => void;
}

interface QueuedPhotoItem {
  id: string;
  file: File;
  previewUrl: string;
  preparedPromise: Promise<PreparedPhotoPair>;
  status: "pending" | "uploading" | "done" | "error";
  error?: string;
}

const MAX_BATCH_FILES = 10;
const UPLOAD_CONCURRENCY = 2;

export function PhotoUploadSheet({
  open,
  groupId,
  pollId,
  placeName,
  defaultLocationLabel = null,
  defaultLat = null,
  defaultLng = null,
  onClose,
  onUploaded,
}: PhotoUploadSheetProps) {
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  const [items, setItems] = useState<QueuedPhotoItem[]>([]);
  const [caption, setCaption] = useState("");
  const [locationLabel, setLocationLabel] = useState(defaultLocationLabel || "");
  const [locationCoords, setLocationCoords] = useState<{
    lat: number | null;
    lng: number | null;
  }>({ lat: defaultLat, lng: defaultLng });
  const [geoNotice, setGeoNotice] = useState<string | null>(null);

  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setLocationLabel(defaultLocationLabel || "");
      setLocationCoords({ lat: defaultLat, lng: defaultLng });
      setGeoNotice(null);
      setErrorMessage(null);
      setUploading(false);
      setProgress(0);
    } else {
      setItems((prev) => {
        for (const it of prev) URL.revokeObjectURL(it.previewUrl);
        return [];
      });
      setCaption("");
      setUploading(false);
      setProgress(0);
      setErrorMessage(null);
    }
  }, [open, defaultLocationLabel, defaultLat, defaultLng]);

  useBodyScrollLock(open);

  if (!open) return null;

  function handleFilesSelected(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setErrorMessage(null);

    const incoming = Array.from(fileList);
    const next: QueuedPhotoItem[] = [];

    for (const file of incoming) {
      if (items.length + next.length >= MAX_BATCH_FILES) {
        setErrorMessage(`Mỗi lượt chọn tối đa ${MAX_BATCH_FILES} ảnh (bạn có thể đăng nhiều lượt tùy thích).`);
        break;
      }
      if (!isLikelyImageFile(file)) {
        setErrorMessage("Chỉ hỗ trợ ảnh JPEG, PNG, WebP hoặc HEIC.");
        continue;
      }
      if (file.size > 15 * 1024 * 1024) {
        setErrorMessage(`Ảnh "${file.name}" quá lớn (tối đa 15 MB trước khi nén).`);
        continue;
      }
      const itemId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      next.push({
        id: itemId,
        file,
        previewUrl: URL.createObjectURL(file),
        preparedPromise: preparePhotoPairInBrowser(file, `photo-${itemId}`),
        status: "pending",
      });
    }

    if (next.length > 0) {
      setItems((prev) => [...prev, ...next]);
    }
  }

  function removeItem(id: string) {
    setItems((prev) => {
      const target = prev.find((x) => x.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((x) => x.id !== id);
    });
  }

  function handleAttachCurrentLocation() {
    setGeoNotice(null);
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGeoNotice("Trình duyệt không hỗ trợ định vị. Bạn cứ nhập tên địa điểm ở trên.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocationCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        if (!locationLabel.trim()) {
          setLocationLabel(
            `Vị trí check-in (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)})`,
          );
        }
        setGeoNotice(
          `Đã gắn tọa độ (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}).`,
        );
      },
      () => {
        setGeoNotice("Chưa lấy được vị trí GPS. Bạn vẫn có thể tự nhập tên quán hoặc khu vực.");
      },
      { enableHighAccuracy: false, timeout: 5000, maximumAge: 60_000 },
    );
  }

  async function startUpload() {
    const targets = items.filter((it) => it.status === "pending" || it.status === "error");
    if (targets.length === 0) return;

    setUploading(true);
    setErrorMessage(null);
    setProgress(5);

    const progressById = new Map<string, number>();
    const updateOverallProgress = () => {
      let sum = 0;
      for (const t of targets) {
        sum += progressById.get(t.id) ?? 0;
      }
      setProgress(Math.max(5, Math.min(100, Math.round((sum / targets.length) * 100))));
    };

    const trimmedCaption = caption.trim();
    const trimmedLocation = locationLabel.trim();
    let nextIdx = 0;
    let failedCount = 0;

    async function runWorker() {
      while (nextIdx < targets.length) {
        const current = targets[nextIdx];
        nextIdx += 1;

        setItems((prev) =>
          prev.map((it) =>
            it.id === current.id ? { ...it, status: "uploading", error: undefined } : it,
          ),
        );

        try {
          const prepared = await current.preparedPromise;
          progressById.set(current.id, 0.1);
          updateOverallProgress();

          const uploaded = await uploadPreparedPhoto({
            groupId,
            pollId,
            prepared,
            caption: trimmedCaption || undefined,
            locationLabel: trimmedLocation || undefined,
            locationLat: locationCoords.lat,
            locationLng: locationCoords.lng,
            onProgress: (ratio) => {
              progressById.set(current.id, 0.1 + ratio * 0.9);
              updateOverallProgress();
            },
          });

          progressById.set(current.id, 1);
          updateOverallProgress();
          setItems((prev) =>
            prev.map((it) => (it.id === current.id ? { ...it, status: "done" } : it)),
          );
          trackEvent("photo_uploaded", {
            has_location: Boolean(trimmedLocation || locationCoords.lat != null),
          });
          onUploaded(uploaded);
        } catch (err) {
          failedCount += 1;
          progressById.set(current.id, 1);
          updateOverallProgress();
          const msg = err instanceof Error ? err.message : "Tải ảnh thất bại.";
          setItems((prev) =>
            prev.map((it) =>
              it.id === current.id ? { ...it, status: "error", error: msg } : it,
            ),
          );
        }
      }
    }

    const workerCount = Math.min(UPLOAD_CONCURRENCY, targets.length);
    await Promise.all(Array.from({ length: workerCount }, () => runWorker()));

    setUploading(false);
    if (failedCount === 0) {
      onClose();
    } else {
      setErrorMessage(`${failedCount} ảnh chưa tải lên được. Bạn bấm "Thử lại" cho các ảnh lỗi nhé.`);
    }
  }

  const remainingToUpload = items.filter((it) => it.status !== "done").length;

  return (
    <ModalFrame titleId="photo-upload-title" size="lg">
      <header className="modal-header">
        <div>
          <h2 id="photo-upload-title" className="text-lg font-bold text-[var(--ink-primary)]">
            Đăng ảnh vào phòng
          </h2>
          <p className="mt-0.5 text-sm text-[var(--ink-secondary)]">
            Phòng: <span className="font-semibold text-[var(--ink-primary)]">{placeName}</span>
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng hộp thoại"
          className="flex min-h-10 min-w-10 items-center justify-center rounded-xl text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </header>
      <div className="modal-content overflow-y-auto">
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="sr-only"
          onChange={(e) => {
            handleFilesSelected(e.target.files);
            e.target.value = "";
          }}
        />
        <input
          ref={galleryInputRef}
          type="file"
          multiple
          accept="image/*"
          className="sr-only"
          onChange={(e) => {
            handleFilesSelected(e.target.files);
            e.target.value = "";
          }}
        />

        <div className="mt-4 grid grid-cols-2 gap-3">
          <button
            type="button"
            disabled={uploading || items.length >= MAX_BATCH_FILES}
            onClick={() => cameraInputRef.current?.click()}
            className="flex min-h-20 flex-col items-center justify-center gap-1.5 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] p-3 text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
          >
            <Camera className="h-5 w-5 text-[var(--accent-brick)]" aria-hidden="true" />
            <span>Chụp ảnh</span>
          </button>
          <button
            type="button"
            disabled={uploading || items.length >= MAX_BATCH_FILES}
            onClick={() => galleryInputRef.current?.click()}
            className="flex min-h-20 flex-col items-center justify-center gap-1.5 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] p-3 text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
          >
            <ImagePlus className="h-5 w-5 text-[var(--accent-brick)]" aria-hidden="true" />
            <span>Chọn nhiều ảnh</span>
          </button>
        </div>

        {items.length > 0 && (
          <div className="mt-4 space-y-3">
            <div className="flex items-center justify-between text-xs text-[var(--ink-secondary)]">
              <span className="font-semibold">Đã chọn {items.length}/{MAX_BATCH_FILES} ảnh lượt này</span>
              {!uploading && (
                <button
                  type="button"
                  onClick={() => {
                    for (const it of items) URL.revokeObjectURL(it.previewUrl);
                    setItems([]);
                  }}
                  className="font-semibold text-[var(--ink-muted)] hover:text-[var(--status-danger)]"
                >
                  Xóa tất cả
                </button>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2">
              {items.map((item) => (
                <div
                  key={item.id}
                  className="relative overflow-hidden rounded-xl border border-[var(--border-paper)] bg-[var(--bg-subtle)]"
                >
                  <img
                    src={item.previewUrl}
                    alt="Xem trước ảnh"
                    className="h-24 w-full object-cover"
                  />
                  {item.status === "uploading" && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/50 text-white">
                      <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                    </div>
                  )}
                  {item.status === "done" && (
                    <div className="absolute inset-0 flex items-center justify-center bg-emerald-950/55 text-emerald-300">
                      <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
                    </div>
                  )}
                  {item.status === "error" && (
                    <div className="absolute inset-x-0 bottom-0 bg-red-900/90 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                      Lỗi tải lên
                    </div>
                  )}
                  {!uploading && item.status !== "done" && (
                    <button
                      type="button"
                      onClick={() => removeItem(item.id)}
                      aria-label="Bỏ ảnh này"
                      className="absolute right-1 top-1 flex h-8 w-8 items-center justify-center rounded-full bg-black/75 text-white hover:bg-red-600"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div>
              <label
                htmlFor="lunch-photo-caption"
                className="block text-sm font-semibold text-[var(--ink-primary)]"
              >
                Chú thích chung (không bắt buộc)
              </label>
              <input
                id="lunch-photo-caption"
                type="text"
                maxLength={140}
                disabled={uploading}
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder="Ví dụ: Quán siêu ngon, view cực chill!"
                className="mt-1 min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-base sm:text-sm"
              />
            </div>

            <div className="space-y-1.5 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="photo-location-label"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-primary)]"
                >
                  <MapPin className="h-3.5 w-3.5 text-[var(--accent-brick)]" aria-hidden="true" />
                  <span>Gắn địa điểm chụp ảnh</span>
                </label>
                <button
                  type="button"
                  disabled={uploading}
                  onClick={handleAttachCurrentLocation}
                  className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-[var(--status-finalized-soft)] px-2.5 text-xs font-semibold text-[var(--status-finalized)] hover:opacity-90"
                >
                  <LocateFixed className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Lấy vị trí hiện tại</span>
                </button>
              </div>
              <input
                id="photo-location-label"
                type="text"
                maxLength={160}
                disabled={uploading}
                value={locationLabel}
                onChange={(e) => setLocationLabel(e.target.value)}
                placeholder="Nhập tên quán hoặc khu vực..."
                className="min-h-10 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-base sm:text-sm"
              />
              {geoNotice && (
                <p className="text-xs text-[var(--ink-secondary)]">{geoNotice}</p>
              )}
            </div>

            {uploading && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-[var(--ink-secondary)]">
                  <span>Đang tối ưu &amp; tải ảnh lên R2...</span>
                  <span className="tabular-nums font-semibold">{progress}%</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                  <div
                    className="h-full rounded-full bg-[var(--accent-brick)] transition-all duration-200"
                    style={{ width: `${progress}%` }}
                  />
                </div>
              </div>
            )}

            {errorMessage && (
              <div
                role="alert"
                className="rounded-xl border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] px-3 py-2 text-xs text-[var(--status-danger)]"
              >
                {errorMessage}
              </div>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                disabled={uploading}
                onClick={onClose}
                className="min-h-11 flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] text-sm font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={uploading || remainingToUpload === 0}
                onClick={startUpload}
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--accent-brick)] text-sm font-semibold text-white hover:bg-[var(--accent-brick-hover)] disabled:opacity-60"
              >
                {errorMessage && <RefreshCw className="h-4 w-4" aria-hidden="true" />}
                <span>
                  {uploading
                    ? "Đang tải..."
                    : errorMessage
                      ? `Thử lại (${remainingToUpload})`
                      : `Đăng ${remainingToUpload} ảnh`}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </ModalFrame>
  );
}

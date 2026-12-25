"use client";

import {
  Camera,
  CheckCircle2,
  ImagePlus,
  Loader2,
  MapPin,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { LocationPickerField } from "@/components/location/LocationPickerField";
import { ModalFrame } from "@/components/ui/ModalFrame";
import { trackEvent } from "@/lib/analytics/client";
import {
  isLikelyImageFile,
  type PreparedPhotoPair,
  preparePhotoPairInBrowser,
} from "@/lib/client/image-compress";
import { uploadPreparedPhoto } from "@/lib/client/photo-uploader";
import { useBodyScrollLock } from "@/lib/client/use-body-scroll-lock";
import type { LunchPhoto } from "@/lib/domain/types";

interface PhotoUploadSheetProps {
  open: boolean;
  groupId: string;
  roomName: string;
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
  roomName,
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
  const [locationExpanded, setLocationExpanded] = useState(false);

  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setLocationLabel(defaultLocationLabel || "");
      setLocationCoords({ lat: defaultLat, lng: defaultLng });
      setLocationExpanded(false);
      setErrorMessage(null);
      setUploading(false);
      setProgress(0);
    } else {
      setItems((prev) => {
        for (const it of prev) URL.revokeObjectURL(it.previewUrl);
        return [];
      });
      setCaption("");
      setLocationExpanded(false);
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
    <ModalFrame
      titleId="photo-upload-title"
      size="lg"
      onClose={onClose}
      disableDismiss={uploading}
    >
      <header className="modal-header items-center border-b border-[var(--border-paper)] pb-3">
        <div className="min-w-0">
          <h2 id="photo-upload-title" className="text-lg font-bold text-[var(--ink-primary)]">
            Đăng ảnh vào phòng
          </h2>
          <p className="mt-0.5 truncate text-sm text-[var(--ink-secondary)]">
            Phòng: <span className="font-semibold text-[var(--ink-primary)]">{roomName}</span>
          </p>
        </div>
        <button
          type="button"
          disabled={uploading}
          onClick={onClose}
          aria-label="Đóng hộp thoại"
          className="flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-xl text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </header>
      <div className="modal-content flex-1 overflow-y-auto pt-4">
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

        {errorMessage && (
          <div
            role="alert"
            className="mt-3 rounded-xl border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] px-3 py-2 text-xs text-[var(--status-danger)]"
          >
            {errorMessage}
          </div>
        )}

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
                  className="inline-flex min-h-9 items-center rounded-lg px-2 font-semibold text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--status-danger)]"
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
                    <div
                      title={item.error || "Lỗi tải lên"}
                      className="absolute inset-x-0 bottom-0 bg-[#961c24]/95 px-1.5 py-1 text-[10px] font-semibold leading-tight text-white"
                    >
                      <span className="line-clamp-2">{item.error || "Lỗi tải lên"}</span>
                    </div>
                  )}
                  {!uploading && item.status !== "done" && (
                    <button
                      type="button"
                      onClick={() => removeItem(item.id)}
                      aria-label="Bỏ ảnh này"
                      className="absolute right-1 top-1 flex h-9 w-9 items-center justify-center rounded-full bg-black/75 text-white hover:bg-[#b92b32]"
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

            <div className="space-y-2 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5 text-xs text-[var(--ink-secondary)]">
                  <MapPin
                    className="h-3.5 w-3.5 shrink-0 text-[var(--accent-brick)]"
                    aria-hidden="true"
                  />
                  <span className="shrink-0 font-semibold text-[var(--ink-primary)]">
                    Địa điểm chụp:
                  </span>
                  <span className="truncate">
                    {locationLabel.trim() ||
                      (locationCoords.lat != null && locationCoords.lng != null
                        ? `${locationCoords.lat.toFixed(4)}, ${locationCoords.lng.toFixed(4)}`
                        : "Không gắn")}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => setLocationExpanded((prev) => !prev)}
                  className="inline-flex min-h-8 shrink-0 items-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
                >
                  {locationExpanded ? "Thu gọn" : "Đổi"}
                </button>
              </div>
              {locationExpanded && (
                <LocationPickerField
                  title="Chọn địa điểm chụp ảnh"
                  openSignal={locationExpanded}
                  autoLocateOnOpen={!locationLabel.trim() && locationCoords.lat == null}
                  allowClear
                  disabled={uploading}
                  value={{
                    label: locationLabel,
                    lat: locationCoords.lat,
                    lng: locationCoords.lng,
                  }}
                  onChange={(next) => {
                    setLocationLabel(next.label);
                    setLocationCoords({ lat: next.lat, lng: next.lng });
                  }}
                />
              )}
            </div>

            {uploading && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-[var(--ink-secondary)]">
                  <span>Đang tối ưu &amp; tải ảnh lên...</span>
                  <span className="tabular-nums font-semibold">{progress}%</span>
                </div>
                <div
                  role="progressbar"
                  aria-label="Tiến trình tải ảnh"
                  aria-valuenow={progress}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="h-2 overflow-hidden rounded-full bg-[var(--bg-subtle)]"
                >
                  <div
                    className="h-full rounded-full bg-[var(--accent-brick-solid)] transition-all duration-200"
                    style={{ width: `${progress}%` }}
                  />
                </div>
              </div>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                disabled={uploading}
                onClick={onClose}
                className="min-h-11 flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] text-sm font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={uploading || remainingToUpload === 0}
                onClick={startUpload}
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--accent-brick-solid)] text-sm font-semibold text-white hover:bg-[var(--accent-brick-solid-hover)] disabled:opacity-60"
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

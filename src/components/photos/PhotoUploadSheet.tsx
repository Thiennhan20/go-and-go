"use client";

import {
  Camera,
  CheckCircle2,
  Film,
  ImagePlus,
  Loader2,
  MapPin,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { LocationPickerField } from "@/components/location/LocationPickerField";
import { LiveCameraCapture } from "@/components/photos/LiveCameraCapture";
import { ModalFrame } from "@/components/ui/ModalFrame";
import { trackEvent } from "@/lib/analytics/client";
import {
  type PreparedPhotoPair,
  preparePhotoPairInBrowser,
} from "@/lib/client/image-compress";
import {
  classifySelectedMediaFile,
  isHeicFile,
  MAX_POST_VIDEO_BYTES,
  MAX_RAW_IMAGE_CLIENT_BYTES,
  ROOM_MEDIA_ACCEPT,
} from "@/lib/client/media-file-core";
import {
  type PendingCommitState,
  UploadAbortedError,
  uploadPreparedPhoto,
} from "@/lib/client/photo-uploader";
import { type PreparedMediaPayload, prepareVideoInBrowser } from "@/lib/client/video-prepare";
import { useBodyScrollLock } from "@/lib/client/use-body-scroll-lock";
import { formatMediaSize } from "@/lib/domain/media";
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
  kind: "image" | "video";
  isHeic?: boolean;
  previewUrl: string;
  previewFailed?: boolean;
  prepared?: PreparedPhotoPair | PreparedMediaPayload;
  pendingCommit?: PendingCommitState | null;
  progress: number;
  status: "pending" | "compressing" | "uploading" | "done" | "error";
  error?: string;
}

const MAX_BATCH_FILES = 10;

function getSafeUploadConcurrency(hasVideos: boolean): number {
  if (hasVideos) return 1;
  if (typeof window === "undefined") return 1;
  const isSmallOrTouch =
    window.innerWidth < 768 ||
    (typeof navigator !== "undefined" && (navigator.hardwareConcurrency ?? 4) <= 4);
  return isSmallOrTouch ? 1 : 2;
}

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
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const previewUrlsRef = useRef<Set<string>>(new Set());
  const itemsRef = useRef<QueuedPhotoItem[]>([]);

  const [items, setItems] = useState<QueuedPhotoItem[]>([]);
  const [cameraCollapsed, setCameraCollapsed] = useState(false);
  const [caption, setCaption] = useState("");
  const [locationLabel, setLocationLabel] = useState("");
  const [locationCoords, setLocationCoords] = useState<{
    lat: number | null;
    lng: number | null;
  }>({ lat: null, lng: null });
  const [locationExpanded, setLocationExpanded] = useState(false);

  const [uploading, setUploading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  itemsRef.current = items;

  const revokeAllPreviews = () => {
    for (const url of previewUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    previewUrlsRef.current.clear();
  };

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      revokeAllPreviews();
    };
  }, []);

  useEffect(() => {
    if (open) {
      setCameraCollapsed(false);
      setLocationLabel("");
      setLocationCoords({ lat: null, lng: null });
      setLocationExpanded(false);
      setErrorMessage(null);
      setUploading(false);
    } else {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      revokeAllPreviews();
      setItems([]);
      setCameraCollapsed(false);
      setCaption("");
      setLocationLabel("");
      setLocationCoords({ lat: null, lng: null });
      setLocationExpanded(false);
      setUploading(false);
      setErrorMessage(null);
    }
  }, [open]);

  useBodyScrollLock(open);

  if (!open) return null;

  function handleFilesSelected(fileList: FileList | File[] | null) {
    if (!fileList || fileList.length === 0) return;
    setErrorMessage(null);

    const incoming = Array.from(fileList);
    const next: QueuedPhotoItem[] = [];

    for (const file of incoming) {
      if (itemsRef.current.length + next.length >= MAX_BATCH_FILES) {
        setErrorMessage(
          `Mỗi lượt chọn tối đa ${MAX_BATCH_FILES} ảnh/video (bạn có thể đăng nhiều lượt tùy thích).`,
        );
        break;
      }
      const kind = classifySelectedMediaFile(file);
      if (!kind) {
        setErrorMessage(
          "Định dạng chưa hỗ trợ. Ảnh: JPG/PNG/WebP/GIF/AVIF/HEIC/BMP. Video: MP4/MOV/WebM/M4V/3GP/OGG/MKV.",
        );
        continue;
      }
      if (kind === "image" && file.size > MAX_RAW_IMAGE_CLIENT_BYTES) {
        setErrorMessage(`Ảnh "${file.name}" quá lớn (tối đa 30 MB trước khi nén).`);
        continue;
      }
      if (kind === "video" && file.size > MAX_POST_VIDEO_BYTES) {
        setErrorMessage(`Video "${file.name}" quá lớn (tối đa 100 MB).`);
        continue;
      }
      const itemId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const previewUrl = URL.createObjectURL(file);
      previewUrlsRef.current.add(previewUrl);
      next.push({
        id: itemId,
        file,
        kind,
        isHeic: kind === "image" && isHeicFile(file),
        previewUrl,
        progress: 0,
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
      if (target) {
        URL.revokeObjectURL(target.previewUrl);
        previewUrlsRef.current.delete(target.previewUrl);
      }
      return prev.filter((x) => x.id !== id);
    });
  }

  function handleCancelActiveUpload() {
    abortControllerRef.current?.abort();
  }

  async function startUpload() {
    if (uploading || abortControllerRef.current) return;
    const targets = itemsRef.current.filter(
      (it) => it.status === "pending" || it.status === "error",
    );
    if (targets.length === 0) return;

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setUploading(true);
    setErrorMessage(null);

    const trimmedCaption = caption.trim();
    const trimmedLocation = locationLabel.trim();
    const targetIds = targets.map((t) => t.id);
    let nextIdx = 0;
    let failedCount = 0;
    let aborted = false;

    const updateItem = (id: string, patch: Partial<QueuedPhotoItem>) => {
      setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
    };

    async function runWorker() {
      while (nextIdx < targetIds.length) {
        if (controller.signal.aborted) {
          aborted = true;
          break;
        }
        const currentId = targetIds[nextIdx];
        nextIdx += 1;

        const current = itemsRef.current.find((it) => it.id === currentId);
        if (!current || current.status === "done") continue;

        try {
          let prepared = current.prepared;
          if (!prepared) {
            updateItem(currentId, { status: "compressing", progress: 4, error: undefined });
            prepared =
              current.kind === "video"
                ? await prepareVideoInBrowser(current.file, `video-${currentId}`)
                : await preparePhotoPairInBrowser(current.file, `photo-${currentId}`);
            if (controller.signal.aborted) {
              aborted = true;
              updateItem(currentId, { prepared, status: "pending", progress: 0 });
              break;
            }
            updateItem(currentId, { prepared, status: "uploading", progress: 10 });
          } else {
            updateItem(currentId, { status: "uploading", progress: 10, error: undefined });
          }

          const uploaded = await uploadPreparedPhoto({
            groupId,
            prepared,
            caption: trimmedCaption || undefined,
            locationLabel: trimmedLocation || undefined,
            locationLat: locationCoords.lat,
            locationLng: locationCoords.lng,
            signal: controller.signal,
            existingCommit: current.pendingCommit ?? null,
            onPutCompleted: (commitState) => {
              updateItem(currentId, { pendingCommit: commitState });
            },
            onProgress: (ratio) => {
              updateItem(currentId, {
                progress: Math.max(10, Math.min(99, Math.round(10 + ratio * 90))),
              });
            },
          });

          updateItem(currentId, { status: "done", progress: 100, pendingCommit: null, error: undefined });
          trackEvent("photo_uploaded", {
            has_location: Boolean(trimmedLocation || locationCoords.lat != null),
          });
          onUploaded(uploaded);
        } catch (err) {
          if (err instanceof UploadAbortedError || controller.signal.aborted) {
            aborted = true;
            updateItem(currentId, { status: "pending", progress: 0 });
            break;
          }
          failedCount += 1;
          const msg =
            err instanceof TypeError
              ? "Mất kết nối mạng khi tải ảnh."
              : err instanceof Error
                ? err.message
                : "Tải ảnh thất bại.";
          updateItem(currentId, { status: "error", error: msg });
        }
      }
    }

    const hasVideos = targets.some((it) => it.kind === "video");
    const workerCount = Math.min(getSafeUploadConcurrency(hasVideos), targets.length);
    await Promise.all(Array.from({ length: workerCount }, () => runWorker()));

    if (abortControllerRef.current === controller) {
      abortControllerRef.current = null;
    }
    setUploading(false);

    if (aborted) {
      setErrorMessage("Đã hủy tải lên. Các mục hoàn tất vẫn được giữ, bạn có thể bấm tiếp tục.");
    } else if (failedCount === 0) {
      onClose();
    } else {
      setErrorMessage(
        `${failedCount} mục chưa tải lên được. Bạn bấm "Thử lại" cho các mục lỗi nhé.`,
      );
    }
  }

  const remainingToUpload = items.filter((it) => it.status !== "done").length;
  const doneCount = items.filter((it) => it.status === "done").length;
  const overallProgress =
    items.length === 0
      ? 0
      : Math.round(
          items.reduce((sum, it) => sum + (it.status === "error" ? 0 : it.progress), 0) /
            items.length,
        );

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
            Đăng ảnh &amp; video vào phòng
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
          ref={galleryInputRef}
          type="file"
          multiple
          accept={ROOM_MEDIA_ACCEPT}
          className="sr-only"
          onChange={(e) => {
            handleFilesSelected(e.target.files);
            e.target.value = "";
          }}
        />

        {!cameraCollapsed && items.length < MAX_BATCH_FILES ? (
          <LiveCameraCapture
            active={open && !cameraCollapsed && !uploading && items.length < MAX_BATCH_FILES}
            disabled={uploading}
            onCapture={(file) => handleFilesSelected([file])}
            onPickGallery={() => galleryInputRef.current?.click()}
            galleryLabel="Ảnh / Video"
            captureLabel="Chụp ảnh vào phòng"
            statusBadge={items.length > 0 ? `${items.length}/${MAX_BATCH_FILES} mục` : null}
            onCollapse={items.length > 0 ? () => setCameraCollapsed(true) : undefined}
          />
        ) : (
          items.length < MAX_BATCH_FILES && (
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={uploading}
                onClick={() => setCameraCollapsed(false)}
                className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] px-3 text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
              >
                <Camera className="h-4 w-4 text-[var(--accent-brick)]" aria-hidden="true" />
                <span>Mở camera</span>
              </button>
              <button
                type="button"
                disabled={uploading}
                onClick={() => galleryInputRef.current?.click()}
                className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] px-3 text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
              >
                <ImagePlus className="h-4 w-4 text-[var(--accent-brick)]" aria-hidden="true" />
                <span>Chọn thêm ảnh/video</span>
              </button>
            </div>
          )
        )}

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
              <span className="font-semibold">
                Đã chọn {items.length}/{MAX_BATCH_FILES} mục
                {doneCount > 0 ? ` · Đã xong ${doneCount}` : ""}
              </span>
              {!uploading && (
                <button
                  type="button"
                  onClick={() => {
                    revokeAllPreviews();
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
                  {item.kind === "video" ? (
                    item.previewFailed ? (
                      <div className="flex h-24 w-full flex-col items-center justify-center gap-1 bg-zinc-900 px-2 text-center text-white">
                        <Film className="h-5 w-5 opacity-85" aria-hidden="true" />
                        <span className="text-[10px] font-bold uppercase tracking-wide">Video</span>
                        <span className="text-[9px] text-white/75 tabular-nums">
                          {formatMediaSize(item.file.size)}
                        </span>
                      </div>
                    ) : (
                      <div className="relative h-24 w-full bg-black">
                        <video
                          src={item.previewUrl}
                          muted
                          playsInline
                          preload="metadata"
                          onError={() =>
                            setItems((prev) =>
                              prev.map((it) =>
                                it.id === item.id ? { ...it, previewFailed: true } : it,
                              ),
                            )
                          }
                          className="h-24 w-full object-cover"
                        />
                        <span className="absolute bottom-1 left-1 inline-flex items-center gap-1 rounded-md bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                          <Film className="h-3 w-3" aria-hidden="true" />
                          <span>Video</span>
                        </span>
                      </div>
                    )
                  ) : item.previewFailed ? (
                    <div className="flex h-24 w-full flex-col items-center justify-center gap-1 bg-[var(--bg-subtle)] px-2 text-center text-[var(--ink-secondary)]">
                      <ImagePlus className="h-5 w-5 text-[var(--accent-brick)]" aria-hidden="true" />
                      <span className="text-[10px] font-bold uppercase tracking-wide">
                        {item.isHeic ? "HEIC" : "Ảnh"}
                      </span>
                      <span className="text-[9px] text-[var(--ink-muted)]">Sẽ tự chuyển đổi</span>
                    </div>
                  ) : (
                    <img
                      src={item.previewUrl}
                      alt="Xem trước ảnh"
                      onError={() =>
                        setItems((prev) =>
                          prev.map((it) => (it.id === item.id ? { ...it, previewFailed: true } : it)),
                        )
                      }
                      className="h-24 w-full object-cover"
                    />
                  )}
                  {(item.status === "compressing" || item.status === "uploading") && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-black/55 px-1.5 text-white">
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span className="text-[10px] font-semibold tabular-nums">
                        {item.status === "compressing"
                          ? item.kind === "video"
                            ? "Đang chuẩn bị..."
                            : "Đang nén..."
                          : `${item.progress}%`}
                      </span>
                      <div className="h-1 w-full overflow-hidden rounded-full bg-white/25">
                        <div
                          className="h-full rounded-full bg-white transition-all duration-150"
                          style={{ width: `${Math.max(5, item.progress)}%` }}
                        />
                      </div>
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
                      className="absolute right-1 top-1 flex h-8 w-8 items-center justify-center rounded-full bg-black/75 text-white hover:bg-[#b92b32]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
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
                placeholder="Ví dụ: Khoảnh khắc đẹp hôm nay!"
                className="mt-1 min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-base sm:text-sm"
              />
            </div>

            {(() => {
              const hasRoomDefaultLocation = Boolean(
                defaultLocationLabel?.trim() || (defaultLat != null && defaultLng != null),
              );
              const hasPhotoLocation = Boolean(
                locationLabel.trim() || (locationCoords.lat != null && locationCoords.lng != null),
              );
              const matchesRoomDefault =
                hasRoomDefaultLocation &&
                locationLabel === (defaultLocationLabel || "") &&
                locationCoords.lat === defaultLat &&
                locationCoords.lng === defaultLng;

              if (!hasPhotoLocation && !locationExpanded) {
                return (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={uploading}
                      onClick={() => setLocationExpanded(true)}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] px-3 text-xs font-semibold text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] disabled:opacity-50"
                    >
                      <MapPin className="h-3.5 w-3.5 text-[var(--accent-brick)]" aria-hidden="true" />
                      <span>+ Thêm vị trí (không bắt buộc)</span>
                    </button>
                  </div>
                );
              }

              return (
                <div className="space-y-2 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5 text-xs text-[var(--ink-secondary)]">
                      <MapPin
                        className="h-3.5 w-3.5 shrink-0 text-[var(--accent-brick)]"
                        aria-hidden="true"
                      />
                      <span className="shrink-0 font-semibold text-[var(--ink-primary)]">
                        {matchesRoomDefault ? "Theo vị trí phòng:" : "Vị trí ảnh:"}
                      </span>
                      <span className="truncate">
                        {locationLabel.trim() ||
                          (locationCoords.lat != null && locationCoords.lng != null
                            ? `${locationCoords.lat.toFixed(4)}, ${locationCoords.lng.toFixed(4)}`
                            : "Chưa gắn")}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {hasRoomDefaultLocation && !matchesRoomDefault && (
                        <button
                          type="button"
                          disabled={uploading}
                          onClick={() => {
                            setLocationLabel(defaultLocationLabel || "");
                            setLocationCoords({ lat: defaultLat, lng: defaultLng });
                          }}
                          className="inline-flex min-h-8 items-center rounded-lg border border-[var(--border-paper)] bg-[var(--bg-surface)] px-2.5 text-xs font-semibold text-[var(--status-finalized)] hover:bg-[var(--status-finalized-soft)] disabled:opacity-50"
                        >
                          Dùng vị trí phòng
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={uploading}
                        onClick={() => setLocationExpanded((prev) => !prev)}
                        className="inline-flex min-h-8 shrink-0 items-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
                      >
                        {locationExpanded ? "Thu gọn" : "Đổi"}
                      </button>
                    </div>
                  </div>
                  {locationExpanded && (
                    <LocationPickerField
                      title="Chọn vị trí ảnh (không bắt buộc)"
                      openSignal={locationExpanded}
                      autoLocateOnOpen={false}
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
              );
            })()}

            {uploading && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-[var(--ink-secondary)]">
                  <span>Đang tối ưu &amp; tải lên...</span>
                  <span className="tabular-nums font-semibold">{overallProgress}%</span>
                </div>
                <div
                  role="progressbar"
                  aria-label="Tiến trình tải ảnh và video"
                  aria-valuenow={overallProgress}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="h-2 overflow-hidden rounded-full bg-[var(--bg-subtle)]"
                >
                  <div
                    className="h-full rounded-full bg-[var(--accent-brick-solid)] transition-all duration-200"
                    style={{ width: `${overallProgress}%` }}
                  />
                </div>
              </div>
            )}

            <div className="flex gap-2">
              {uploading ? (
                <button
                  type="button"
                  onClick={handleCancelActiveUpload}
                  className="min-h-11 flex-1 rounded-xl border border-[var(--status-danger)]/40 bg-[var(--status-danger-soft)] text-sm font-semibold text-[var(--status-danger)] hover:opacity-90"
                >
                  Hủy tải lên
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-11 flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] text-sm font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
                >
                  Đóng
                </button>
              )}
              <button
                type="button"
                disabled={uploading || remainingToUpload === 0}
                onClick={() => void startUpload()}
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--accent-brick-solid)] text-sm font-semibold text-white hover:bg-[var(--accent-brick-solid-hover)] disabled:opacity-60"
              >
                {!uploading && items.some((it) => it.status === "error") && (
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                )}
                <span>
                  {uploading
                    ? `Đang tải (${doneCount}/${items.length})...`
                    : items.some((it) => it.status === "error")
                      ? `Thử lại (${remainingToUpload})`
                      : `Đăng ${remainingToUpload} mục`}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </ModalFrame>
  );
}

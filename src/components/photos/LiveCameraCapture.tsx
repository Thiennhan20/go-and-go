"use client";

import { CameraOff, ChevronUp, ImagePlus, Loader2, RefreshCw, SwitchCamera } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  buildCameraConstraints,
  type CameraDeviceInfo,
  type CameraErrorKind,
  type CameraFacing,
  classifyCameraError,
  getCameraErrorMessage,
  pickNextDeviceId,
  resolveCameraCapabilities,
} from "@/lib/client/camera-core";

interface LiveCameraCaptureProps {
  active: boolean;
  disabled?: boolean;
  onCapture: (file: File) => void;
  onPickGallery: () => void;
  galleryLabel?: string;
  captureLabel?: string;
  statusBadge?: string | null;
  onCollapse?: () => void;
}

const MAX_CAPTURE_SIDE = 1920;
const CAPTURE_JPEG_QUALITY = 0.92;

function stopMediaStream(stream: MediaStream | null) {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // Ignore already-stopped track errors
    }
  }
}

async function listVideoDevices(): Promise<CameraDeviceInfo[]> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) {
    return [];
  }
  try {
    const all = await navigator.mediaDevices.enumerateDevices();
    return all
      .filter((d) => d.kind === "videoinput")
      .map((d) => ({ deviceId: d.deviceId, label: d.label }));
  } catch {
    return [];
  }
}

export function LiveCameraCapture({
  active,
  disabled = false,
  onCapture,
  onPickGallery,
  galleryLabel = "Thư viện",
  captureLabel = "Chụp ảnh",
  statusBadge = null,
  onCollapse,
}: LiveCameraCaptureProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const devicesRef = useRef<CameraDeviceInfo[]>([]);
  const activeDeviceIdRef = useRef<string | null>(null);
  const sessionSeqRef = useRef(0);
  const activeRef = useRef(active);
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [errorKind, setErrorKind] = useState<CameraErrorKind | null>(null);
  const [effectiveFacing, setEffectiveFacing] = useState<CameraFacing>("environment");
  const [canSwitch, setCanSwitch] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [snapping, setSnapping] = useState(false);
  const [flash, setFlash] = useState(false);

  activeRef.current = active;

  const stopStream = useCallback(() => {
    stopMediaStream(streamRef.current);
    streamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const attachStream = useCallback(
    async (
      stream: MediaStream,
      desiredFacing: CameraFacing,
      seq: number,
    ): Promise<boolean> => {
      if (seq !== sessionSeqRef.current || !mountedRef.current || !activeRef.current) {
        stopMediaStream(stream);
        return false;
      }

      streamRef.current = stream;
      const videoTrack = stream.getVideoTracks()[0];
      const settings = videoTrack?.getSettings?.();
      activeDeviceIdRef.current = settings?.deviceId ?? null;

      const videoEl = videoRef.current;
      if (videoEl) {
        videoEl.srcObject = stream;
        try {
          await videoEl.play();
        } catch {
          // Safari may finish autoplay right after metadata arrives
        }
      }

      const devices = await listVideoDevices();
      if (seq !== sessionSeqRef.current || !mountedRef.current || !activeRef.current) {
        stopStream();
        return false;
      }
      devicesRef.current = devices;

      const caps = resolveCameraCapabilities(devices, settings?.facingMode ?? null, desiredFacing);
      setCanSwitch(caps.canSwitchCamera);
      setEffectiveFacing(caps.resolvedFacing);
      setErrorKind(null);
      setStatus("ready");
      return true;
    },
    [stopStream],
  );

  const startCamera = useCallback(
    async (desiredFacing: CameraFacing, mode: "initial" | "switch" = "initial") => {
      const seq = ++sessionSeqRef.current;
      const prevDeviceId = activeDeviceIdRef.current;

      // Bắt buộc dừng stream cũ trước khi mở stream mới để tránh lỗi NotReadableError trên iOS/Android
      stopStream();

      if (mode === "switch") {
        setSwitching(true);
      } else {
        setStatus("loading");
      }
      setErrorKind(null);

      if (typeof window !== "undefined" && !window.isSecureContext) {
        if (seq === sessionSeqRef.current && mountedRef.current) {
          setStatus("error");
          setErrorKind("insecure");
          setSwitching(false);
        }
        return;
      }

      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        if (seq === sessionSeqRef.current && mountedRef.current) {
          setStatus("error");
          setErrorKind("unsupported");
          setSwitching(false);
        }
        return;
      }

      const candidateConstraints: MediaStreamConstraints[] =
        mode === "switch"
          ? [
              buildCameraConstraints(desiredFacing, { exactFacing: true }),
              ...(pickNextDeviceId(devicesRef.current, prevDeviceId, desiredFacing)
                ? [
                    buildCameraConstraints(desiredFacing, {
                      deviceId: pickNextDeviceId(devicesRef.current, prevDeviceId, desiredFacing),
                    }),
                  ]
                : []),
              buildCameraConstraints(desiredFacing),
            ]
          : [
              buildCameraConstraints(desiredFacing),
              { audio: false, video: { facingMode: desiredFacing } },
              { audio: false, video: true },
            ];

      let lastErr: unknown = null;
      for (const constraints of candidateConstraints) {
        if (seq !== sessionSeqRef.current || !mountedRef.current || !activeRef.current) {
          return;
        }
        try {
          const stream = await navigator.mediaDevices.getUserMedia(constraints);
          await attachStream(stream, desiredFacing, seq);
          if (seq === sessionSeqRef.current && mountedRef.current) {
            setSwitching(false);
          }
          return;
        } catch (err) {
          lastErr = err;
          const kind = classifyCameraError(err);
          // Dừng ngay khi user từ chối quyền hoặc không có camera — không thử lại thừa
          if (kind === "denied" || kind === "not_found") {
            break;
          }
        }
      }

      if (seq === sessionSeqRef.current && mountedRef.current) {
        setStatus("error");
        setErrorKind(classifyCameraError(lastErr));
        setSwitching(false);
      }
    },
    [attachStream, stopStream],
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      sessionSeqRef.current += 1;
      if (flashTimerRef.current !== null) {
        clearTimeout(flashTimerRef.current);
        flashTimerRef.current = null;
      }
      stopStream();
    };
  }, [stopStream]);

  useEffect(() => {
    if (!active) {
      sessionSeqRef.current += 1;
      stopStream();
      setSwitching(false);
      return;
    }

    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      return;
    }

    void startCamera("environment", "initial");

    const onVisibilityChange = () => {
      if (!activeRef.current) return;
      if (document.visibilityState === "hidden") {
        sessionSeqRef.current += 1;
        stopStream();
      } else {
        void startCamera(effectiveFacingRef.current, "initial");
      }
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      sessionSeqRef.current += 1;
      stopStream();
    };
    // startCamera manages facing changes explicitly via handleSwitchCamera
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  const effectiveFacingRef = useRef<CameraFacing>(effectiveFacing);
  effectiveFacingRef.current = effectiveFacing;

  async function handleSwitchCamera() {
    if (disabled || switching || !canSwitch) return;
    const nextFacing: CameraFacing = effectiveFacing === "user" ? "environment" : "user";
    await startCamera(nextFacing, "switch");
  }

  async function handleSnap() {
    if (disabled || snapping || status !== "ready") return;
    const video = videoRef.current;
    if (!video || video.videoWidth <= 0 || video.videoHeight <= 0) return;

    setSnapping(true);
    setFlash(true);
    if (flashTimerRef.current !== null) clearTimeout(flashTimerRef.current);
    flashTimerRef.current = setTimeout(() => {
      flashTimerRef.current = null;
      if (mountedRef.current) setFlash(false);
    }, 120);

    const canvas = document.createElement("canvas");
    try {
      const scale = Math.min(1, MAX_CAPTURE_SIDE / Math.max(video.videoWidth, video.videoHeight));
      const width = Math.max(1, Math.round(video.videoWidth * scale));
      const height = Math.max(1, Math.round(video.videoHeight * scale));
      canvas.width = width;
      canvas.height = height;

      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      if (effectiveFacing === "user") {
        ctx.translate(width, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(video, 0, 0, width, height);

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), "image/jpeg", CAPTURE_JPEG_QUALITY),
      );
      if (!blob) return;

      const file = new File([blob], `camera-${Date.now()}.jpg`, { type: "image/jpeg" });
      onCapture(file);
    } finally {
      canvas.width = 0;
      canvas.height = 0;
      if (mountedRef.current) setSnapping(false);
    }
  }

  const canRetry = errorKind !== "unsupported" && errorKind !== "insecure" && errorKind !== "not_found";

  return (
    <div className="relative overflow-hidden rounded-2xl border border-[var(--border-paper)] bg-[#11100f]">
      <div className="relative aspect-[4/3] w-full overflow-hidden sm:aspect-[16/10]">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={`h-full w-full object-cover transition-opacity duration-200 ${
            effectiveFacing === "user" ? "scale-x-[-1]" : ""
          } ${status === "ready" ? "opacity-100" : "opacity-0"}`}
        />

        {flash && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-white/70 transition-opacity duration-100"
          />
        )}

        {(statusBadge || onCollapse) && (
          <div className="pointer-events-none absolute inset-x-2.5 top-2.5 z-10 flex items-center justify-between gap-2">
            {statusBadge ? (
              <span className="inline-flex items-center rounded-full bg-black/65 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-xs tabular-nums">
                {statusBadge}
              </span>
            ) : (
              <span />
            )}

            {onCollapse && (
              <button
                type="button"
                disabled={disabled}
                onClick={onCollapse}
                className="pointer-events-auto inline-flex min-h-8 items-center gap-1 rounded-full bg-black/65 px-2.5 text-[11px] font-semibold text-white backdrop-blur-xs hover:bg-black/80 disabled:opacity-50"
              >
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Thu gọn</span>
              </button>
            )}
          </div>
        )}

        {status === "loading" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 text-center text-white/90">
            <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
            <p className="text-xs font-medium">Đang mở camera…</p>
          </div>
        )}

        {status === "error" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-5 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white/85">
              <CameraOff className="h-5 w-5" aria-hidden="true" />
            </div>
            <p className="max-w-xs text-xs leading-relaxed text-white/90">
              {getCameraErrorMessage(errorKind ?? "unknown")}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {canRetry && (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => void startCamera(effectiveFacing, "initial")}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-white/15 px-3.5 text-xs font-semibold text-white hover:bg-white/25 disabled:opacity-50"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Thử lại</span>
                </button>
              )}
              <button
                type="button"
                disabled={disabled}
                onClick={onPickGallery}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-[var(--accent-brick-solid)] px-3.5 text-xs font-semibold text-white hover:bg-[var(--accent-brick-solid-hover)] disabled:opacity-50"
              >
                <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Chọn từ thư viện</span>
              </button>
            </div>
          </div>
        )}

        {status !== "error" && (
          <div className="absolute inset-x-0 bottom-0 z-10 flex items-center justify-between gap-3 bg-gradient-to-t from-black/75 via-black/35 to-transparent px-4 pb-3 pt-8">
            <button
              type="button"
              disabled={disabled}
              onClick={onPickGallery}
              aria-label={`Chọn ảnh từ ${galleryLabel.toLowerCase()}`}
              className="inline-flex min-h-10 min-w-[82px] items-center justify-center gap-1.5 rounded-xl bg-black/55 px-3 text-xs font-semibold text-white backdrop-blur-xs hover:bg-black/75 disabled:opacity-50"
            >
              <ImagePlus className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{galleryLabel}</span>
            </button>

            <button
              type="button"
              disabled={disabled || snapping || status !== "ready"}
              onClick={() => void handleSnap()}
              aria-label={captureLabel}
              className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border-[3px] border-white bg-white/15 p-1 transition-transform active:scale-95 disabled:opacity-50"
            >
              <span className="block h-full w-full rounded-full bg-white" />
            </button>

            {canSwitch ? (
              <button
                type="button"
                disabled={disabled || switching}
                onClick={() => void handleSwitchCamera()}
                aria-label={
                  effectiveFacing === "user"
                    ? "Chuyển sang camera sau"
                    : "Chuyển sang camera trước"
                }
                className="inline-flex min-h-10 min-w-[82px] items-center justify-center gap-1.5 rounded-xl bg-black/55 px-3 text-xs font-semibold text-white backdrop-blur-xs hover:bg-black/75 disabled:opacity-50"
              >
                <SwitchCamera
                  className={`h-4 w-4 shrink-0 ${switching ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
                <span>Xoay cam</span>
              </button>
            ) : (
              <span className="min-w-[82px]" aria-hidden="true" />
            )}
          </div>
        )}
      </div>
    </div>
  );
}


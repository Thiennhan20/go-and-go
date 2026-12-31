"use client";

import { MAX_POST_VIDEO_BYTES } from "../domain/media";
import type { CompressedPhotoResult, PreparedPhotoPair } from "./image-compress";
import { resolveClientVideoMime } from "./media-file-core";

export interface PreparedMediaPayload extends PreparedPhotoPair {
  hasSeparateThumb?: boolean;
}

const VIDEO_EXTRACT_TIMEOUT_MS = 6000;
const THUMB_MAX_SIDE = 640;

function releaseCanvas(canvas: HTMLCanvasElement | null) {
  if (!canvas) return;
  try {
    canvas.width = 0;
    canvas.height = 0;
  } catch {
    // Ignore
  }
}

async function extractVideoMetadataAndPoster(
  file: File,
  outputBaseName: string,
): Promise<{
  width: number;
  height: number;
  durationSeconds: number | null;
  thumb: CompressedPhotoResult | null;
}> {
  if (typeof document === "undefined" || typeof URL === "undefined") {
    return { width: 0, height: 0, durationSeconds: null, thumb: null };
  }

  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "metadata";

  let canvas: HTMLCanvasElement | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const waitEvent = (eventName: "loadedmetadata" | "seeked" | "loadeddata", timeoutMs: number) =>
    new Promise<boolean>((resolve) => {
      let settled = false;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        video.removeEventListener(eventName, onOk);
        video.removeEventListener("error", onErr);
        resolve(ok);
      };
      const onOk = () => done(true);
      const onErr = () => done(false);
      video.addEventListener(eventName, onOk, { once: true });
      video.addEventListener("error", onErr, { once: true });
      timer = setTimeout(() => done(false), timeoutMs);
    });

  try {
    video.src = objectUrl;
    const loaded = await waitEvent("loadedmetadata", VIDEO_EXTRACT_TIMEOUT_MS);
    if (!loaded) {
      return { width: 0, height: 0, durationSeconds: null, thumb: null };
    }

    const width = Number.isFinite(video.videoWidth) ? Math.max(0, Math.round(video.videoWidth)) : 0;
    const height = Number.isFinite(video.videoHeight)
      ? Math.max(0, Math.round(video.videoHeight))
      : 0;
    const durationSeconds =
      Number.isFinite(video.duration) && video.duration > 0
        ? Math.min(7200, Math.round(video.duration))
        : null;

    if (width <= 0 || height <= 0) {
      return { width: 0, height: 0, durationSeconds, thumb: null };
    }

    const targetTime =
      Number.isFinite(video.duration) && video.duration > 0.2
        ? Math.min(0.25, video.duration * 0.1)
        : 0;

    if (targetTime > 0) {
      const seekPromise = waitEvent("seeked", 3000);
      try {
        video.currentTime = targetTime;
        await seekPromise;
      } catch {
        // Ignore seek failure; fall back to frame 0 if already decoded
      }
    } else if (video.readyState < 2) {
      await waitEvent("loadeddata", 3000);
    }

    if (video.readyState < 2) {
      return { width, height, durationSeconds, thumb: null };
    }

    const scale = Math.min(1, THUMB_MAX_SIDE / Math.max(width, height));
    const thumbW = Math.max(1, Math.round(width * scale));
    const thumbH = Math.max(1, Math.round(height * scale));
    canvas = document.createElement("canvas");
    canvas.width = thumbW;
    canvas.height = thumbH;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return { width, height, durationSeconds, thumb: null };
    }
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, thumbW, thumbH);
    ctx.drawImage(video, 0, 0, thumbW, thumbH);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas!.toBlob((b) => resolve(b), "image/jpeg", 0.78),
    );
    if (!blob || blob.size === 0 || blob.size > 800 * 1024) {
      return { width, height, durationSeconds, thumb: null };
    }

    return {
      width,
      height,
      durationSeconds,
      thumb: {
        file: new File([blob], `${outputBaseName}-thumb.jpg`, { type: "image/jpeg" }),
        width: thumbW,
        height: thumbH,
      },
    };
  } catch {
    return { width: 0, height: 0, durationSeconds: null, thumb: null };
  } finally {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    releaseCanvas(canvas);
    try {
      video.pause();
      video.removeAttribute("src");
      video.load();
    } catch {
      // Ignore cleanup errors
    }
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Chuẩn bị video trước khi upload trực tiếp lên Cloudflare R2:
 *   - Kiểm tra MIME & giới hạn 100 MiB.
 *   - Cố gắng trích thời lượng, kích thước và ảnh đại diện JPEG (~40 KB) phía trình duyệt.
 *   - Nếu trình duyệt không giải mã được codec (ví dụ MKV hoặc MOV H.265 trên Chrome cũ),
 *     vẫn cho upload gốc kèm thumb = null.
 */
export async function prepareVideoInBrowser(
  file: File,
  outputBaseName = "video",
): Promise<PreparedMediaPayload> {
  if (file.size <= 0) {
    throw new Error("Tệp video trống hoặc không hợp lệ.");
  }
  if (file.size > MAX_POST_VIDEO_BYTES) {
    throw new Error(`Video "${file.name}" vượt quá giới hạn 100 MB.`);
  }

  const mimeType = resolveClientVideoMime(file);
  if (!mimeType) {
    throw new Error(
      "Định dạng video chưa được hỗ trợ. Hỗ trợ MP4, MOV, WebM, M4V, 3GP, OGG hoặc MKV.",
    );
  }

  const extracted = await extractVideoMetadataAndPoster(file, outputBaseName);
  const fullFile = file.type === mimeType ? file : new File([file], file.name, { type: mimeType });
  const fullResult: CompressedPhotoResult = {
    file: fullFile,
    width: extracted.width,
    height: extracted.height,
  };

  return {
    full: fullResult,
    thumb: extracted.thumb ?? fullResult,
    hasSeparateThumb: Boolean(extracted.thumb),
    mediaType: "video",
    mimeType,
    durationSeconds: extracted.durationSeconds,
  };
}


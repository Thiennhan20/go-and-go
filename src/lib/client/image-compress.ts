"use client";

import {
  MAX_POST_IMAGE_BYTES,
  type MediaKind,
  type SupportedMediaMime,
} from "../domain/media";
import {
  isAnimatedWebpBytes,
  isGifFile,
  isHeicFile,
  isLikelyImageFile,
  isWebpFile,
} from "./media-file-core";

export { isHeicFile, isLikelyImageFile };

export interface CompressedPhotoResult {
  file: File;
  width: number;
  height: number;
}

export interface CompressPhotoOptions {
  maxSide?: number;
  quality?: number;
}

export interface PreparedPhotoPair {
  full: CompressedPhotoResult;
  thumb: CompressedPhotoResult;
  mediaType?: MediaKind;
  mimeType?: SupportedMediaMime;
  durationSeconds?: number | null;
}

type DecodedImageSource = {
  source: CanvasImageSource;
  width: number;
  height: number;
  release: () => void;
};

function releaseCanvas(canvas: HTMLCanvasElement | null | undefined) {
  if (!canvas) return;
  try {
    canvas.width = 0;
    canvas.height = 0;
  } catch {
    // Bỏ qua nếu canvas đã bị GC
  }
}

function renderSourceToCanvas(
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  maxSide: number,
): { canvas: HTMLCanvasElement; width: number; height: number } | null {
  const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
  const width = Math.max(1, Math.round(srcW * scale));
  const height = Math.max(1, Math.round(srcH * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    releaseCanvas(canvas);
    return null;
  }
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, width, height);
  return { canvas, width, height };
}

function encodeCanvasAsJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), "image/jpeg", quality));
}

async function exportJpegWithinLimit(
  canvas: HTMLCanvasElement,
  fileName: string,
  primaryQuality: number,
  maxTargetBytes: number,
): Promise<File | null> {
  let blob = await encodeCanvasAsJpeg(canvas, primaryQuality);
  if (blob && blob.size > maxTargetBytes && primaryQuality > 0.82) {
    blob = await encodeCanvasAsJpeg(canvas, 0.82);
  }
  if (blob && blob.size > maxTargetBytes) {
    blob = await encodeCanvasAsJpeg(canvas, 0.72);
  }
  if (!blob) return null;
  return new File([blob], fileName, { type: "image/jpeg" });
}

async function decodeWithLazyHeicTo(file: File): Promise<DecodedImageSource | null> {
  try {
    const mod = await import("heic-to/csp");
    const looksHeic = isHeicFile(file) || (await mod.isHeic(file).catch(() => false));
    if (!looksHeic) return null;

    if (typeof createImageBitmap === "function") {
      try {
        const bitmap = await mod.heicTo({ blob: file, type: "bitmap" });
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          release: () => bitmap.close(),
        };
      } catch {
        // Fallback sang chuyển sang Blob JPEG nếu browser không hỗ trợ bitmap trực tiếp
      }
    }

    const jpegBlob = await mod.heicTo({ blob: file, type: "image/jpeg", quality: 0.92 });
    const convertedFile = new File([jpegBlob], "converted.jpg", { type: "image/jpeg" });
    return await decodeNativeImageSource(convertedFile);
  } catch {
    return null;
  }
}

async function decodeNativeImageSource(file: File): Promise<DecodedImageSource | null> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        release: () => bitmap.close(),
      };
    } catch {
      // Fallback sang HTMLImageElement nếu trình duyệt từ chối decode bitmap
    }
  }

  const imageUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Không đọc được tệp ảnh đã chọn."));
      el.src = imageUrl;
    });
    return {
      source: img,
      width: img.width,
      height: img.height,
      release: () => URL.revokeObjectURL(imageUrl),
    };
  } catch {
    URL.revokeObjectURL(imageUrl);
    return null;
  }
}

async function decodeImageSource(file: File): Promise<DecodedImageSource | null> {
  const nativeDecoded = await decodeNativeImageSource(file);
  if (nativeDecoded) return nativeDecoded;

  // Lazy-load heic-to/csp chỉ khi browser không tự decode được (ví dụ Chrome/Firefox trên Windows/Android)
  return decodeWithLazyHeicTo(file);
}

async function detectAnimatedImageMime(file: File): Promise<"image/gif" | "image/webp" | null> {
  if (isGifFile(file)) {
    return "image/gif";
  }
  if (isWebpFile(file)) {
    try {
      const slice = file.slice(0, 4096);
      const bytes = new Uint8Array(await slice.arrayBuffer());
      if (isAnimatedWebpBytes(bytes)) {
        return "image/webp";
      }
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Nén ảnh phía trình duyệt giữ nguyên chất lượng cao (mặc định Full HD+ 2048px, JPEG 0.90),
 * tự hạ nén (0.82 -> 0.72) nếu ảnh 48MP-50MP trên điện thoại vẫn vượt ngưỡng 4.6 MB,
 * và giải phóng ImageBitmap/canvas ngay sau khi vẽ xong.
 */
export async function compressPhotoInBrowser(
  file: File,
  outputBaseName = "photo",
  options?: CompressPhotoOptions,
): Promise<CompressedPhotoResult> {
  const maxSide = options?.maxSide ?? 2048;
  const primaryQuality = options?.quality ?? 0.9;

  const decoded = await decodeImageSource(file);
  if (!decoded) {
    if (isHeicFile(file)) {
      throw new Error(
        "Không chuyển đổi được ảnh HEIC/HEIF này. Vui lòng chụp trực tiếp hoặc chọn ảnh JPG/PNG/WebP.",
      );
    }
    throw new Error(
      "Trình duyệt không giải mã được định dạng ảnh này. Vui lòng thử ảnh JPG, PNG, WebP, GIF, AVIF hoặc HEIC.",
    );
  }

  let released = false;
  const safeReleaseDecoded = () => {
    if (!released) {
      released = true;
      decoded.release();
    }
  };
  let canvas: HTMLCanvasElement | null = null;
  try {
    const drawn = renderSourceToCanvas(decoded.source, decoded.width, decoded.height, maxSide);
    safeReleaseDecoded();
    if (!drawn) {
      return { file, width: decoded.width, height: decoded.height };
    }
    canvas = drawn.canvas;
    const compressedFile = await exportJpegWithinLimit(
      drawn.canvas,
      `${outputBaseName}.jpg`,
      primaryQuality,
      4.6 * 1024 * 1024,
    );
    if (!compressedFile) {
      return { file, width: drawn.width, height: drawn.height };
    }
    return { file: compressedFile, width: drawn.width, height: drawn.height };
  } finally {
    safeReleaseDecoded();
    releaseCanvas(canvas);
  }
}

/**
 * Decode ảnh 1 lần duy nhất để xuất đồng thời:
 *   - `full`: 2048px @ 0.90 cho Lightbox xem phóng to sắc nét (riêng GIF/WebP động giữ nguyên file gốc!)
 *   - `thumb`: 640px @ 0.78 (~40–70 KB) cho lưới ảnh trong phòng và bảng tin
 * Giải phóng bitmap ảnh gốc ngay sau khi vẽ xong `fullCanvas` để giảm mạnh RAM trên Safari iOS.
 */
export async function preparePhotoPairInBrowser(
  file: File,
  outputBaseName = "photo",
): Promise<PreparedPhotoPair> {
  const animatedMime = await detectAnimatedImageMime(file);
  if (animatedMime) {
    if (file.size > MAX_POST_IMAGE_BYTES) {
      throw new Error(
        `Ảnh động (${animatedMime === "image/gif" ? "GIF" : "WebP"}) vượt quá giới hạn 15 MB.`,
      );
    }

    const decodedAnimated = await decodeNativeImageSource(file);
    let width = 0;
    let height = 0;
    let thumbResult: CompressedPhotoResult | null = null;
    if (decodedAnimated) {
      width = decodedAnimated.width;
      height = decodedAnimated.height;
      let thumbCanvas: HTMLCanvasElement | null = null;
      try {
        const drawnThumb = renderSourceToCanvas(
          decodedAnimated.source,
          decodedAnimated.width,
          decodedAnimated.height,
          640,
        );
        decodedAnimated.release();
        if (drawnThumb) {
          thumbCanvas = drawnThumb.canvas;
          const thumbFile = await exportJpegWithinLimit(
            thumbCanvas,
            `${outputBaseName}-thumb.jpg`,
            0.78,
            800 * 1024,
          );
          if (thumbFile) {
            thumbResult = {
              file: thumbFile,
              width: drawnThumb.width,
              height: drawnThumb.height,
            };
          }
        }
      } finally {
        decodedAnimated.release();
        releaseCanvas(thumbCanvas);
      }
    }

    const typedFullFile =
      file.type === animatedMime ? file : new File([file], file.name, { type: animatedMime });
    const fullResult: CompressedPhotoResult = { file: typedFullFile, width, height };
    return {
      full: fullResult,
      thumb: thumbResult ?? fullResult,
      mediaType: "image",
      mimeType: animatedMime,
      durationSeconds: null,
    };
  }

  const decoded = await decodeImageSource(file);
  if (!decoded) {
    if (isHeicFile(file)) {
      throw new Error(
        "Không chuyển đổi được ảnh HEIC/HEIF này. Vui lòng chụp trực tiếp hoặc chọn ảnh JPG/PNG/WebP.",
      );
    }
    throw new Error(
      "Trình duyệt không giải mã được định dạng ảnh này. Vui lòng thử ảnh JPG, PNG, WebP, GIF, AVIF hoặc HEIC.",
    );
  }

  let released = false;
  const safeReleaseDecoded = () => {
    if (!released) {
      released = true;
      decoded.release();
    }
  };

  let fullCanvas: HTMLCanvasElement | null = null;
  let thumbCanvas: HTMLCanvasElement | null = null;

  try {
    const drawnFull = renderSourceToCanvas(decoded.source, decoded.width, decoded.height, 2048);
    // Giải phóng ảnh gốc (có thể lên tới 48MP) ngay sau khi đã vẽ sang canvas <=2048px
    safeReleaseDecoded();

    if (!drawnFull) {
      const fallback = { file, width: decoded.width, height: decoded.height };
      return { full: fallback, thumb: fallback };
    }
    fullCanvas = drawnFull.canvas;

    // Downscale trực tiếp từ fullCanvas (<=2048px) xuống 640px
    const drawnThumb = renderSourceToCanvas(fullCanvas, drawnFull.width, drawnFull.height, 640);
    thumbCanvas = drawnThumb?.canvas ?? null;

    const fullFile = await exportJpegWithinLimit(
      fullCanvas,
      `${outputBaseName}.jpg`,
      0.9,
      4.6 * 1024 * 1024,
    );
    releaseCanvas(fullCanvas);
    fullCanvas = null;

    const thumbFile = thumbCanvas
      ? await exportJpegWithinLimit(thumbCanvas, `${outputBaseName}-thumb.jpg`, 0.78, 800 * 1024)
      : null;
    releaseCanvas(thumbCanvas);
    thumbCanvas = null;

    const fullResult: CompressedPhotoResult = {
      file: fullFile ?? file,
      width: drawnFull.width,
      height: drawnFull.height,
    };
    const thumbResult: CompressedPhotoResult = thumbFile
      ? {
          file: thumbFile,
          width: drawnThumb?.width ?? drawnFull.width,
          height: drawnThumb?.height ?? drawnFull.height,
        }
      : fullResult;

    return {
      full: fullResult,
      thumb: thumbResult,
      mediaType: "image",
      mimeType: fullResult.file.type === "image/jpeg" ? "image/jpeg" : undefined,
      durationSeconds: null,
    };
  } finally {
    safeReleaseDecoded();
    releaseCanvas(fullCanvas);
    releaseCanvas(thumbCanvas);
  }
}

export async function compressAvatarSquareInBrowser(file: File): Promise<File> {
  if (!isLikelyImageFile(file)) {
    return file;
  }
  const decoded = await decodeImageSource(file);
  if (!decoded) {
    if (isHeicFile(file)) {
      throw new Error(
        "Không chuyển đổi được ảnh HEIC/HEIF này. Vui lòng chọn ảnh JPG/PNG/WebP.",
      );
    }
    const compressed = await compressPhotoInBrowser(file, "avatar", {
      maxSide: 384,
      quality: 0.9,
    });
    return compressed.file;
  }

  let released = false;
  const safeReleaseDecoded = () => {
    if (!released) {
      released = true;
      decoded.release();
    }
  };
  let canvas: HTMLCanvasElement | null = null;
  try {
    const minSide = Math.max(1, Math.min(decoded.width, decoded.height));
    const size = Math.min(384, minSide);
    const sx = Math.floor((decoded.width - minSide) / 2);
    const sy = Math.floor((decoded.height - minSide) / 2);

    canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return file;
    }
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, size, size);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(decoded.source, sx, sy, minSide, minSide, 0, 0, size, size);
    safeReleaseDecoded();

    const blob = await encodeCanvasAsJpeg(canvas, 0.9);
    if (!blob) return file;
    return new File([blob], "avatar.jpg", { type: "image/jpeg" });
  } finally {
    safeReleaseDecoded();
    releaseCanvas(canvas);
  }
}

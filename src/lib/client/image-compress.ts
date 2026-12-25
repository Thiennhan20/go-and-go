"use client";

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
}

const IMAGE_EXTENSION_RE = /\.(jpe?g|png|webp|heic|heif|gif)$/i;
const HEIC_FILE_RE = /\.(heic|heif)$/i;

export function isHeicFile(file: File): boolean {
  const mime = (file.type || "").toLowerCase();
  if (mime === "image/heic" || mime === "image/heif") return true;
  return HEIC_FILE_RE.test(file.name || "");
}

/**
 * Một số máy Android / WebView Zalo trả `file.type === ""` hoặc `"application/octet-stream"`.
 * Kiểm tra thêm phần mở rộng tệp để không chặn oan ảnh chụp thật.
 */
export function isLikelyImageFile(file: File): boolean {
  if (file.type.startsWith("image/")) return true;
  if (!file.type || file.type === "application/octet-stream") {
    return IMAGE_EXTENSION_RE.test(file.name || "");
  }
  return false;
}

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

async function decodeImageSource(
  file: File,
): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  release: () => void;
} | null> {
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
        "Trình duyệt này chưa hỗ trợ ảnh HEIC/HEIF. Vui lòng chụp trực tiếp hoặc chọn ảnh JPG/PNG/WebP.",
      );
    }
    return { file, width: 0, height: 0 };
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
 *   - `full`: 2048px @ 0.90 cho Lightbox xem phóng to sắc nét
 *   - `thumb`: 640px @ 0.78 (~40–70 KB) cho lưới ảnh trong phòng và bảng tin
 * Giải phóng bitmap ảnh gốc ngay sau khi vẽ xong `fullCanvas` để giảm mạnh RAM trên Safari iOS.
 */
export async function preparePhotoPairInBrowser(
  file: File,
  outputBaseName = "photo",
): Promise<PreparedPhotoPair> {
  const decoded = await decodeImageSource(file);
  if (!decoded) {
    if (isHeicFile(file)) {
      throw new Error(
        "Trình duyệt này chưa hỗ trợ ảnh HEIC/HEIF. Vui lòng chụp trực tiếp hoặc chọn ảnh JPG/PNG/WebP.",
      );
    }
    const fallback = { file, width: 0, height: 0 };
    return { full: fallback, thumb: fallback };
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

    return { full: fullResult, thumb: thumbResult };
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
        "Trình duyệt này chưa hỗ trợ ảnh HEIC/HEIF. Vui lòng chọn ảnh JPG/PNG/WebP.",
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

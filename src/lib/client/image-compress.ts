"use client";

export interface CompressedPhotoResult {
  file: File;
  width: number;
  height: number;
}

const IMAGE_EXTENSION_RE = /\.(jpe?g|png|webp|heic|heif|gif)$/i;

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

/**
 * Nén ảnh phía trình duyệt giữ nguyên chất lượng cao (Full HD+ 2048px, JPEG 0.90),
 * tự hạ nén (0.82 -> 0.72) nếu ảnh 48MP-50MP trên điện thoại vẫn vượt ngưỡng 4.6 MB,
 * và lấp nền trắng trước khi xuất JPEG để tránh PNG trong suốt bị đen nền.
 */
export interface CompressPhotoOptions {
  maxSide?: number;
  quality?: number;
}

export async function compressPhotoInBrowser(
  file: File,
  outputBaseName = "photo",
  options?: CompressPhotoOptions,
): Promise<CompressedPhotoResult> {
  const maxSide = options?.maxSide ?? 2048;
  const primaryQuality = options?.quality ?? 0.9;

  const renderToCanvas = (source: CanvasImageSource, srcW: number, srcH: number) => {
    const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
    const width = Math.max(1, Math.round(srcW * scale));
    const height = Math.max(1, Math.round(srcH * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, 0, 0, width, height);
    return { canvas, width, height };
  };

  let drawn: { canvas: HTMLCanvasElement; width: number; height: number } | null = null;

  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      try {
        drawn = renderToCanvas(bitmap, bitmap.width, bitmap.height);
      } finally {
        bitmap.close();
      }
    } catch {
      drawn = null;
    }
  }

  if (!drawn) {
    const imageUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("Không đọc được tệp ảnh đã chọn."));
        el.src = imageUrl;
      });
      drawn = renderToCanvas(img, img.width, img.height);
      if (!drawn) {
        return { file, width: img.width, height: img.height };
      }
    } finally {
      URL.revokeObjectURL(imageUrl);
    }
  }

  if (!drawn) {
    return { file, width: 0, height: 0 };
  }

  const encodeAtQuality = (q: number) =>
    new Promise<Blob | null>((resolve) =>
      drawn!.canvas.toBlob((b) => resolve(b), "image/jpeg", q),
    );

  const maxTargetBytes = 4.6 * 1024 * 1024;
  let blob = await encodeAtQuality(primaryQuality);
  if (blob && blob.size > maxTargetBytes && primaryQuality > 0.82) {
    blob = await encodeAtQuality(0.82);
  }
  if (blob && blob.size > maxTargetBytes) {
    blob = await encodeAtQuality(0.72);
  }

  if (!blob) {
    return { file, width: drawn.width, height: drawn.height };
  }

  const compressedFile = new File([blob], `${outputBaseName}.jpg`, {
    type: "image/jpeg",
  });
  return { file: compressedFile, width: drawn.width, height: drawn.height };
}

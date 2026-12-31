import type { SupportedVideoMime } from "../domain/media";

// Giữ module thuần (không runtime relative import) để `node --test` import trực tiếp không lỗi ESM.
export const MAX_POST_IMAGE_BYTES = 15 * 1024 * 1024; // 15 MiB
export const MAX_POST_VIDEO_BYTES = 100 * 1024 * 1024; // 100 MiB
export const MAX_RAW_IMAGE_CLIENT_BYTES = 30 * 1024 * 1024; // 30 MiB

const SUPPORTED_VIDEO_MIME_LIST = new Set<SupportedVideoMime>([
  "video/mp4",
  "video/quicktime",
  "video/webm",
  "video/3gpp",
  "video/ogg",
  "video/x-matroska",
]);

const VIDEO_MIME_ALIASES: Record<string, SupportedVideoMime> = {
  "video/x-m4v": "video/mp4",
  "video/m4v": "video/mp4",
  "video/x-quicktime": "video/quicktime",
  "video/3gpp2": "video/3gpp",
  "video/3gp": "video/3gpp",
  "application/ogg": "video/ogg",
  "video/x-ogv": "video/ogg",
  "video/matroska": "video/x-matroska",
};

const VIDEO_EXT_TO_MIME: Record<string, SupportedVideoMime> = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  qt: "video/quicktime",
  webm: "video/webm",
  "3gp": "video/3gpp",
  "3g2": "video/3gpp",
  ogv: "video/ogg",
  ogg: "video/ogg",
  mkv: "video/x-matroska",
};

export const IMAGE_ONLY_ACCEPT =
  "image/jpeg,image/png,image/webp,image/avif,image/bmp,image/gif,image/heic,image/heif,.jpg,.jpeg,.jfif,.png,.webp,.avif,.bmp,.gif,.heic,.heif";

export const ROOM_MEDIA_ACCEPT = [
  IMAGE_ONLY_ACCEPT,
  "video/mp4,video/quicktime,video/webm,video/x-m4v,video/3gpp,video/ogg,video/x-matroska,.mp4,.m4v,.mov,.webm,.3gp,.3g2,.ogv,.ogg,.mkv",
].join(",");

const IMAGE_EXTENSION_RE = /\.(jpe?g|jfif|png|webp|avif|bmp|gif|heic|heif)$/i;
const VIDEO_EXTENSION_RE = /\.(mp4|m4v|mov|webm|3gp|3g2|ogv|ogg|mkv)$/i;
const HEIC_FILE_RE = /\.(heic|heif)$/i;
const GIF_FILE_RE = /\.gif$/i;
const WEBP_FILE_RE = /\.webp$/i;

export interface MinimalFileLike {
  name: string;
  type: string;
  size?: number;
}

export function isHeicFile(file: MinimalFileLike): boolean {
  const mime = (file.type || "").toLowerCase();
  if (mime === "image/heic" || mime === "image/heif") return true;
  return HEIC_FILE_RE.test(file.name || "");
}

export function isGifFile(file: MinimalFileLike): boolean {
  const mime = (file.type || "").toLowerCase();
  if (mime === "image/gif") return true;
  return GIF_FILE_RE.test(file.name || "");
}

export function isWebpFile(file: MinimalFileLike): boolean {
  const mime = (file.type || "").toLowerCase();
  if (mime === "image/webp") return true;
  return WEBP_FILE_RE.test(file.name || "");
}

/**
 * Một số máy Android / WebView Zalo trả `file.type === ""` hoặc `"application/octet-stream"`.
 * Kiểm tra thêm phần mở rộng tệp để không chặn oan ảnh chụp thật.
 * Chặn SVG vì lý do bảo mật (XSS).
 */
export function isLikelyImageFile(file: MinimalFileLike): boolean {
  const mime = (file.type || "").toLowerCase();
  if (
    mime === "image/svg+xml" ||
    mime === "image/tiff" ||
    /\.(svgz?|tiff?)$/i.test(file.name || "")
  ) {
    return false;
  }
  if (mime.startsWith("image/")) return true;
  if (!mime || mime === "application/octet-stream") {
    return IMAGE_EXTENSION_RE.test(file.name || "");
  }
  return false;
}

export function resolveClientVideoMime(file: MinimalFileLike): SupportedVideoMime | null {
  const cleaned = (file.type || "").split(";")[0].trim().toLowerCase();
  if (cleaned) {
    if (SUPPORTED_VIDEO_MIME_LIST.has(cleaned as SupportedVideoMime)) {
      return cleaned as SupportedVideoMime;
    }
    const aliased = VIDEO_MIME_ALIASES[cleaned];
    if (aliased) return aliased;
    if (cleaned !== "application/octet-stream") {
      return null;
    }
  }
  const cleanName = (file.name || "").trim().toLowerCase();
  const dotIdx = cleanName.lastIndexOf(".");
  if (dotIdx < 0 || dotIdx === cleanName.length - 1) return null;
  const ext = cleanName.slice(dotIdx + 1);
  return VIDEO_EXT_TO_MIME[ext] ?? null;
}

export function isLikelyVideoFile(file: MinimalFileLike): boolean {
  const mime = (file.type || "").toLowerCase();
  if (mime === "application/ogg") return true;
  if (mime.startsWith("video/")) {
    return resolveClientVideoMime(file) !== null;
  }
  if (!mime || mime === "application/octet-stream") {
    return VIDEO_EXTENSION_RE.test(file.name || "");
  }
  return false;
}

export function classifySelectedMediaFile(file: MinimalFileLike): "image" | "video" | null {
  if (isLikelyVideoFile(file)) return "video";
  if (isLikelyImageFile(file)) return "image";
  return null;
}

/**
 * Phát hiện WebP động (animated WebP) bằng cờ animation (0x02) trong chunk VP8X
 * hoặc sự xuất hiện của chunk ANIM trong container RIFF WEBP.
 */
export function isAnimatedWebpBytes(bytes: Uint8Array): boolean {
  if (!bytes || bytes.length < 20) return false;
  const readFourCC = (offset: number) =>
    String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);

  if (readFourCC(0) !== "RIFF" || readFourCC(8) !== "WEBP") return false;

  const readU32LE = (offset: number) =>
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0;

  let pos = 12;
  while (pos + 8 <= bytes.length) {
    const chunkType = readFourCC(pos);
    const chunkLen = readU32LE(pos + 4);
    if (chunkType === "VP8X" && chunkLen >= 1 && pos + 9 <= bytes.length) {
      if ((bytes[pos + 8] & 0x02) !== 0) {
        return true;
      }
    }
    if (chunkType === "ANIM") {
      return true;
    }
    const padded = chunkLen + (chunkLen % 2);
    const nextPos = pos + 8 + padded;
    if (nextPos <= pos) break;
    pos = nextPos;
  }
  return false;
}

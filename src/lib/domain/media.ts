export const MAX_POST_IMAGE_BYTES = 15 * 1024 * 1024; // 15 MiB
export const MAX_POST_VIDEO_BYTES = 100 * 1024 * 1024; // 100 MiB
export const MAX_RAW_IMAGE_CLIENT_BYTES = 30 * 1024 * 1024; // 30 MiB before browser compression
export const MAX_VIDEO_DURATION_SECONDS = 7200; // 2 hours

export type MediaKind = "image" | "video";

export type SupportedImageMime =
  | "image/jpeg"
  | "image/png"
  | "image/webp"
  | "image/gif"
  | "image/avif";

export type SupportedVideoMime =
  | "video/mp4"
  | "video/quicktime"
  | "video/webm"
  | "video/3gpp"
  | "video/ogg"
  | "video/x-matroska";

export type SupportedMediaMime = SupportedImageMime | SupportedVideoMime;

export const SUPPORTED_IMAGE_MIMES = new Set<SupportedImageMime>([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
]);

export const SUPPORTED_VIDEO_MIMES = new Set<SupportedVideoMime>([
  "video/mp4",
  "video/quicktime",
  "video/webm",
  "video/3gpp",
  "video/ogg",
  "video/x-matroska",
]);

const MIME_ALIASES: Record<string, SupportedMediaMime> = {
  "image/jpg": "image/jpeg",
  "image/pjpeg": "image/jpeg",
  "image/jfif": "image/jpeg",
  "image/x-png": "image/png",
  "video/x-m4v": "video/mp4",
  "video/m4v": "video/mp4",
  "video/x-quicktime": "video/quicktime",
  "video/3gpp2": "video/3gpp",
  "video/3gp": "video/3gpp",
  "application/ogg": "video/ogg",
  "video/x-ogv": "video/ogg",
  "video/matroska": "video/x-matroska",
};

const EXT_TO_MIME: Record<string, SupportedMediaMime> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  jfif: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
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

const MIME_TO_EXT: Record<SupportedMediaMime, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
  "video/3gpp": "3gp",
  "video/ogg": "ogv",
  "video/x-matroska": "mkv",
};

const ISO_BMFF_VIDEO_SIBLINGS = new Set<SupportedVideoMime>([
  "video/mp4",
  "video/quicktime",
  "video/3gpp",
]);

const EBML_VIDEO_SIBLINGS = new Set<SupportedVideoMime>([
  "video/webm",
  "video/x-matroska",
]);

const MP4_BRANDS = new Set<string>([
  "isom",
  "iso2",
  "iso3",
  "iso4",
  "iso5",
  "iso6",
  "mp41",
  "mp42",
  "m4v ",
  "m4vh",
  "m4vp",
  "avc1",
  "mp71",
  "dash",
  "msnv",
  "ndas",
  "nmp4",
]);

const AVIF_BRANDS = new Set<string>(["avif", "avis"]);

const HEIC_ONLY_BRANDS = new Set<string>([
  "heic",
  "heix",
  "hevc",
  "hevx",
  "mif1",
  "msf1",
  "heim",
  "heis",
]);

function readAscii(bytes: Uint8Array, start: number, end: number): string {
  let out = "";
  const safeEnd = Math.min(end, bytes.length);
  for (let i = Math.max(0, start); i < safeEnd; i += 1) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  if (offset + 4 > bytes.length) return 0;
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

function extractFileExtension(fileName?: string | null): string {
  if (!fileName) return "";
  const clean = fileName.trim().toLowerCase();
  const dotIdx = clean.lastIndexOf(".");
  if (dotIdx < 0 || dotIdx === clean.length - 1) return "";
  return clean.slice(dotIdx + 1);
}

export function isVideoMime(mimeType: string | null | undefined): boolean {
  if (!mimeType) return false;
  const clean = mimeType.split(";")[0].trim().toLowerCase();
  return SUPPORTED_VIDEO_MIMES.has(clean as SupportedVideoMime) || clean.startsWith("video/");
}

export function inferMediaTypeFromMime(mimeType: string | null | undefined): MediaKind {
  return isVideoMime(mimeType) ? "video" : "image";
}

export function getMaxBytesForMediaKind(kind: MediaKind): number {
  return kind === "video" ? MAX_POST_VIDEO_BYTES : MAX_POST_IMAGE_BYTES;
}

export function normalizeRequestedMediaMime(
  rawMime?: string | null,
  fileName?: string | null,
): SupportedMediaMime | null {
  const cleaned = (rawMime ?? "").split(";")[0].trim().toLowerCase();
  if (cleaned) {
    if (
      SUPPORTED_IMAGE_MIMES.has(cleaned as SupportedImageMime) ||
      SUPPORTED_VIDEO_MIMES.has(cleaned as SupportedVideoMime)
    ) {
      return cleaned as SupportedMediaMime;
    }
    const aliased = MIME_ALIASES[cleaned];
    if (aliased) return aliased;
    if (cleaned !== "application/octet-stream") {
      return null;
    }
  }

  const ext = extractFileExtension(fileName);
  return EXT_TO_MIME[ext] ?? null;
}

export function getExtensionForMediaMime(mime: string | null | undefined): string {
  const normalized = normalizeRequestedMediaMime(mime);
  if (normalized) return MIME_TO_EXT[normalized];
  return "jpg";
}

export function isValidPostObjectExtension(ext: string): boolean {
  return Object.values(MIME_TO_EXT).includes(ext.toLowerCase());
}

/**
 * Phát hiện MIME thực tế từ magic bytes (tương thích cả Buffer & Uint8Array,
 * chạy thuần JS trên Node.js lẫn Cloudflare Workers).
 * Chặn tuyệt đối SVG, HTML, PDF, ZIP và HEIC raw chưa chuyển đổi.
 */
export function detectMediaMimeFromBytes(
  bytes: Uint8Array,
  hintedMime?: string | null,
): SupportedMediaMime | null {
  if (!bytes || bytes.length < 4) return null;

  // JPEG: FF D8 FF
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }

  // WebP: RIFF....WEBP
  if (
    bytes.length >= 12 &&
    readAscii(bytes, 0, 4) === "RIFF" &&
    readAscii(bytes, 8, 12) === "WEBP"
  ) {
    return "image/webp";
  }

  // GIF: GIF87a / GIF89a
  if (bytes.length >= 6) {
    const gifSig = readAscii(bytes, 0, 6);
    if (gifSig === "GIF87a" || gifSig === "GIF89a") {
      return "image/gif";
    }
  }

  // Ogg container: OggS
  if (bytes.length >= 4 && readAscii(bytes, 0, 4) === "OggS") {
    return "video/ogg";
  }

  // EBML (WebM / Matroska): 1A 45 DF A3
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x1a &&
    bytes[1] === 0x45 &&
    bytes[2] === 0xdf &&
    bytes[3] === 0xa3
  ) {
    const asciiHeader = readAscii(bytes, 4, Math.min(bytes.length, 64)).toLowerCase();
    if (asciiHeader.includes("webm")) {
      return "video/webm";
    }
    if (asciiHeader.includes("matroska")) {
      return "video/x-matroska";
    }
    const normalizedHint = normalizeRequestedMediaMime(hintedMime);
    if (normalizedHint && EBML_VIDEO_SIBLINGS.has(normalizedHint as SupportedVideoMime)) {
      return normalizedHint;
    }
    return null;
  }

  // ISO-BMFF (AVIF, MP4, M4V, MOV, 3GP) — box 'ftyp' at offset 4
  if (bytes.length >= 12 && readAscii(bytes, 4, 8) === "ftyp") {
    const boxSize = readUint32BE(bytes, 0);
    const maxScanEnd = boxSize >= 16 ? Math.min(bytes.length, boxSize) : bytes.length;
    const brands: string[] = [readAscii(bytes, 8, 12).toLowerCase()];

    for (let offset = 16; offset + 4 <= maxScanEnd; offset += 4) {
      brands.push(readAscii(bytes, offset, offset + 4).toLowerCase());
    }

    if (brands.some((b) => AVIF_BRANDS.has(b))) {
      return "image/avif";
    }
    if (brands.some((b) => b === "qt  ")) {
      return "video/quicktime";
    }
    if (brands.some((b) => b.startsWith("3gp") || b.startsWith("3g2"))) {
      return "video/3gpp";
    }
    if (brands.some((b) => MP4_BRANDS.has(b))) {
      return "video/mp4";
    }
    // Chặn HEIC/HEIF raw chưa chuyển đổi sang JPEG ở client
    if (brands.some((b) => HEIC_ONLY_BRANDS.has(b))) {
      return null;
    }
    return null;
  }

  return null;
}

/**
 * Kiểm tra MIME thực tế đọc từ R2 có tương thích với MIME ticket đã ký hay không.
 * Tuyệt đối không cho phép tráo chéo giữa image/* và video/*.
 */
export function isDetectedMimeCompatible(
  expectedMime: SupportedMediaMime,
  detectedMime: SupportedMediaMime,
): boolean {
  if (expectedMime === detectedMime) return true;
  if (inferMediaTypeFromMime(expectedMime) !== inferMediaTypeFromMime(detectedMime)) {
    return false;
  }
  if (
    ISO_BMFF_VIDEO_SIBLINGS.has(expectedMime as SupportedVideoMime) &&
    ISO_BMFF_VIDEO_SIBLINGS.has(detectedMime as SupportedVideoMime)
  ) {
    return true;
  }
  if (
    EBML_VIDEO_SIBLINGS.has(expectedMime as SupportedVideoMime) &&
    EBML_VIDEO_SIBLINGS.has(detectedMime as SupportedVideoMime)
  ) {
    return true;
  }
  return false;
}

export function formatMediaDuration(seconds: number | null | undefined): string | null {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < 0) {
    return null;
  }
  const total = Math.max(0, Math.round(seconds));
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function buildPostPhotoObjectKey(
  groupId: string,
  photoId: string,
  ext: string = "jpg",
): string {
  const safeExt = (ext || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
  return `posts/${groupId}/post_${photoId}.${safeExt}`;
}

export function formatMediaSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

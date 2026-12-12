export const MAX_PHOTO_BYTES = 5 * 1024 * 1024; // 5 MiB
export const MAX_THUMB_BYTES = 1024 * 1024; // 1 MiB
const MAX_DIMENSION = 12000;

export type DetectedImageMime = "image/jpeg" | "image/png" | "image/webp";

export interface SanitizedImageResult {
  buffer: Buffer;
  mimeType: DetectedImageMime;
  sizeBytes: number;
  width: number;
  height: number;
}

export class ImageValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImageValidationError";
  }
}

/**
 * Kiểm tra magic bytes thực sự của ảnh để chặn tệp giả mạo (SVG/HTML/PDF...).
 */
export function detectImageMime(bytes: Buffer): DetectedImageMime | null {
  if (bytes.length < 12) {
    return null;
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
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
    bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
    bytes.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }

  return null;
}

function validateDimensions(width: number, height: number) {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width < 1 ||
    height < 1 ||
    width > MAX_DIMENSION ||
    height > MAX_DIMENSION
  ) {
    throw new ImageValidationError("Kích thước ảnh không hợp lệ hoặc tệp ảnh bị hỏng.");
  }
}

function isJpegSofMarker(marker: number): boolean {
  return (
    (marker >= 0xc0 && marker <= 0xc3) ||
    (marker >= 0xc5 && marker <= 0xc7) ||
    (marker >= 0xc9 && marker <= 0xcb) ||
    (marker >= 0xcd && marker <= 0xcf)
  );
}

/**
 * Loại bỏ các segment metadata trong JPEG (APP1 EXIF/GPS/XMP, APP3..APP15, COM),
 * giữ nguyên ảnh nén JPEG và thông số màu JFIF/ICC cần thiết.
 */
function stripJpegMetadata(input: Buffer): { buffer: Buffer; width: number; height: number } {
  if (input.length < 4 || input[0] !== 0xff || input[1] !== 0xd8) {
    throw new ImageValidationError("Tệp JPEG không hợp lệ.");
  }

  const out: Buffer[] = [input.subarray(0, 2)];
  let pos = 2;
  let width = 0;
  let height = 0;
  let reachedScanOrEoi = false;

  while (pos < input.length) {
    if (input[pos] !== 0xff) {
      throw new ImageValidationError("Cấu trúc JPEG bị hỏng.");
    }
    while (pos < input.length && input[pos] === 0xff) {
      pos += 1;
    }
    if (pos >= input.length) {
      break;
    }

    const marker = input[pos];
    pos += 1;

    // Standalone markers (TEM, RST0..RST7)
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      out.push(Buffer.from([0xff, marker]));
      continue;
    }

    // EOI
    if (marker === 0xd9) {
      out.push(Buffer.from([0xff, marker]));
      reachedScanOrEoi = true;
      break;
    }

    // SOS (Start of Scan): copy remainder of entropy-coded data verbatim
    if (marker === 0xda) {
      out.push(Buffer.from([0xff, marker]));
      out.push(input.subarray(pos));
      reachedScanOrEoi = true;
      break;
    }

    if (pos + 2 > input.length) {
      throw new ImageValidationError("Tệp JPEG bị cắt cụt.");
    }
    const segLen = input.readUInt16BE(pos);
    if (segLen < 2 || pos + segLen > input.length) {
      throw new ImageValidationError("Độ dài dữ liệu JPEG không hợp lệ.");
    }

    if (isJpegSofMarker(marker) && segLen >= 7) {
      height = input.readUInt16BE(pos + 3);
      width = input.readUInt16BE(pos + 5);
    }

    // Drop APP1 (0xE1: EXIF/GPS/XMP), APP3..APP15 (0xE3..0xEF: IPTC/Adobe), COM (0xFE)
    const shouldDrop =
      marker === 0xe1 || (marker >= 0xe3 && marker <= 0xef) || marker === 0xfe;

    if (!shouldDrop) {
      out.push(Buffer.from([0xff, marker]));
      out.push(input.subarray(pos, pos + segLen));
    }

    pos += segLen;
  }

  if (!reachedScanOrEoi) {
    throw new ImageValidationError("Tệp JPEG chưa hoàn chỉnh.");
  }
  validateDimensions(width, height);

  return {
    buffer: Buffer.concat(out),
    width,
    height,
  };
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const SAFE_PNG_CHUNKS = new Set([
  "IHDR",
  "PLTE",
  "tRNS",
  "IDAT",
  "IEND",
  "sRGB",
  "gAMA",
  "cHRM",
]);

/**
 * Loại bỏ các chunk metadata trong PNG (eXIf, tEXt, zTXt, iTXt, tIME...),
 * chỉ giữ lại dữ liệu hiển thị và kích thước ảnh từ IHDR.
 */
function stripPngMetadata(input: Buffer): { buffer: Buffer; width: number; height: number } {
  if (input.length < 33 || !input.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new ImageValidationError("Tệp PNG không hợp lệ.");
  }

  const out: Buffer[] = [PNG_SIGNATURE];
  let pos = 8;
  let width = 0;
  let height = 0;
  let sawIend = false;

  while (pos + 12 <= input.length) {
    const length = input.readUInt32BE(pos);
    const totalChunkLen = 12 + length;
    if (length > 0x7fffffff || pos + totalChunkLen > input.length) {
      throw new ImageValidationError("Tệp PNG bị hỏng.");
    }

    const type = input.subarray(pos + 4, pos + 8).toString("ascii");
    if (type === "IHDR" && length >= 8) {
      width = input.readUInt32BE(pos + 8);
      height = input.readUInt32BE(pos + 12);
    }

    if (SAFE_PNG_CHUNKS.has(type)) {
      out.push(input.subarray(pos, pos + totalChunkLen));
    }

    pos += totalChunkLen;
    if (type === "IEND") {
      sawIend = true;
      break;
    }
  }

  if (!sawIend) {
    throw new ImageValidationError("Tệp PNG chưa hoàn chỉnh.");
  }
  validateDimensions(width, height);

  return {
    buffer: Buffer.concat(out),
    width,
    height,
  };
}

function parseVp8Dimensions(chunkType: string, payload: Buffer): { width: number; height: number } | null {
  if (chunkType === "VP8X" && payload.length >= 10) {
    const wMinus1 = payload[4] | (payload[5] << 8) | (payload[6] << 16);
    const hMinus1 = payload[7] | (payload[8] << 8) | (payload[9] << 16);
    return { width: wMinus1 + 1, height: hMinus1 + 1 };
  }
  if (chunkType === "VP8 " && payload.length >= 10) {
    if (payload[3] === 0x9d && payload[4] === 0x01 && payload[5] === 0x2a) {
      return {
        width: payload.readUInt16LE(6) & 0x3fff,
        height: payload.readUInt16LE(8) & 0x3fff,
      };
    }
  }
  if (chunkType === "VP8L" && payload.length >= 5 && payload[0] === 0x2f) {
    const bits = payload.readUInt32LE(1);
    return {
      width: (bits & 0x3fff) + 1,
      height: ((bits >> 14) & 0x3fff) + 1,
    };
  }
  return null;
}

/**
 * Loại bỏ chunk EXIF và XMP trong tệp WebP và cập nhật lại kích thước RIFF header.
 */
function stripWebpMetadata(input: Buffer): { buffer: Buffer; width: number; height: number } {
  if (
    input.length < 20 ||
    input.subarray(0, 4).toString("ascii") !== "RIFF" ||
    input.subarray(8, 12).toString("ascii") !== "WEBP"
  ) {
    throw new ImageValidationError("Tệp WebP không hợp lệ.");
  }

  const out: Buffer[] = [Buffer.from("RIFF\x00\x00\x00\x00WEBP", "latin1")];
  let pos = 12;
  let width = 0;
  let height = 0;
  let payloadSize = 4; // "WEBP"

  while (pos + 8 <= input.length) {
    const chunkType = input.subarray(pos, pos + 4).toString("ascii");
    const chunkLen = input.readUInt32LE(pos + 4);
    const paddedLen = chunkLen + (chunkLen % 2);
    if (pos + 8 + paddedLen > input.length) {
      throw new ImageValidationError("Tệp WebP bị hỏng.");
    }

    const chunkPayload = input.subarray(pos + 8, pos + 8 + chunkLen);
    if (width === 0 || height === 0) {
      const dims = parseVp8Dimensions(chunkType, chunkPayload);
      if (dims) {
        width = dims.width;
        height = dims.height;
      }
    }

    if (chunkType !== "EXIF" && chunkType !== "XMP ") {
      const rawChunk = Buffer.from(input.subarray(pos, pos + 8 + paddedLen));
      if (chunkType === "VP8X" && chunkLen >= 1) {
        // Clear EXIF (0x08) and XMP (0x04) metadata flags in VP8X feature byte
        rawChunk[8] = rawChunk[8] & ~0x0c;
      }
      out.push(rawChunk);
      payloadSize += rawChunk.length;
    }

    pos += 8 + paddedLen;
  }

  validateDimensions(width, height);
  const result = Buffer.concat(out);
  result.writeUInt32LE(payloadSize, 4);

  return {
    buffer: result,
    width,
    height,
  };
}

function sanitizeImageBuffer(input: Buffer): SanitizedImageResult {
  if (!input || input.length === 0) {
    throw new ImageValidationError("Tệp ảnh trống.");
  }
  if (input.length > MAX_PHOTO_BYTES) {
    throw new ImageValidationError("Ảnh vượt quá giới hạn 5 MB.");
  }

  const detected = detectImageMime(input);
  if (!detected) {
    throw new ImageValidationError(
      "Định dạng ảnh không hợp lệ. Chỉ hỗ trợ JPG, PNG hoặc WebP.",
    );
  }

  const stripped =
    detected === "image/jpeg"
      ? stripJpegMetadata(input)
      : detected === "image/png"
        ? stripPngMetadata(input)
        : stripWebpMetadata(input);

  if (stripped.buffer.length > MAX_PHOTO_BYTES) {
    throw new ImageValidationError("Ảnh vượt quá giới hạn 5 MB.");
  }

  return {
    buffer: stripped.buffer,
    mimeType: detected,
    sizeBytes: stripped.buffer.length,
    width: stripped.width,
    height: stripped.height,
  };
}

/**
 * Kiểm tra định dạng, trích kích thước và xóa sạch metadata EXIF/GPS khỏi ảnh bài đăng
 * (chạy thuần JS, tương thích 100% với Cloudflare Workers & Node.js).
 */
export async function sanitizeAndCompressImage(input: Buffer): Promise<SanitizedImageResult> {
  return sanitizeImageBuffer(input);
}

/**
 * Kiểm tra định dạng, trích kích thước và xóa sạch metadata EXIF/GPS khỏi ảnh đại diện (Avatar).
 */
export async function sanitizeAndCompressAvatar(input: Buffer): Promise<SanitizedImageResult> {
  return sanitizeImageBuffer(input);
}

/**
 * Kiểm tra và làm sạch ảnh thumbnail trước khi lưu lên R2.
 */
export async function sanitizeThumbnailImage(input: Buffer): Promise<SanitizedImageResult> {
  const sanitized = sanitizeImageBuffer(input);
  if (sanitized.sizeBytes > MAX_THUMB_BYTES) {
    throw new ImageValidationError("Ảnh thu nhỏ vượt quá giới hạn 1 MB.");
  }
  return sanitized;
}

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  classifySelectedMediaFile,
  isAnimatedWebpBytes,
  isLikelyImageFile,
  isLikelyVideoFile,
  resolveClientVideoMime,
} from "../src/lib/client/media-file-core.ts";
import {
  detectImageMime,
  ImageValidationError,
  sanitizeAndCompressImage,
} from "../src/lib/domain/image-sanitizer.ts";
import {
  buildPostPhotoObjectKey,
  detectMediaMimeFromBytes,
  formatMediaDuration,
  formatMediaSize,
  getExtensionForMediaMime,
  getMaxBytesForMediaKind,
  isDetectedMimeCompatible,
  MAX_POST_IMAGE_BYTES,
  MAX_POST_VIDEO_BYTES,
  normalizeRequestedMediaMime,
} from "../src/lib/domain/media.ts";

function buildMinimalGif(version = "GIF89a", width = 32, height = 24) {
  const buf = Buffer.alloc(14);
  buf.write(version, 0, "ascii");
  buf.writeUInt16LE(width, 6);
  buf.writeUInt16LE(height, 8);
  return buf;
}

function buildFtyp(majorBrand, compatibleBrands = []) {
  const brands = [majorBrand, ...compatibleBrands];
  const size = 16 + compatibleBrands.length * 4;
  const buf = Buffer.alloc(size);
  buf.writeUInt32BE(size, 0);
  buf.write("ftyp", 4, "ascii");
  buf.write(brands[0], 8, "ascii");
  buf.writeUInt32BE(0, 12);
  for (let i = 1; i < brands.length; i += 1) {
    buf.write(brands[i], 12 + i * 4, "ascii");
  }
  return buf;
}

function buildAvifWithIspe(width = 640, height = 480) {
  const ftyp = buildFtyp("avif", ["mif1", "miaf"]);
  const ispe = Buffer.alloc(20);
  ispe.writeUInt32BE(20, 0);
  ispe.write("ispe", 4, "ascii");
  ispe.writeUInt32BE(0, 8);
  ispe.writeUInt32BE(width, 12);
  ispe.writeUInt32BE(height, 16);
  return Buffer.concat([ftyp, ispe]);
}

function buildEbml(docType) {
  const header = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x82, docType.length]);
  return Buffer.concat([header, Buffer.from(docType, "ascii"), Buffer.alloc(8)]);
}

function buildAnimatedWebp() {
  const buf = Buffer.alloc(30);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(22, 4);
  buf.write("WEBP", 8, "ascii");
  buf.write("VP8X", 12, "ascii");
  buf.writeUInt32LE(10, 16);
  buf[20] = 0x02; // animation flag
  return buf;
}

function buildStaticWebp() {
  const buf = Buffer.alloc(30);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(22, 4);
  buf.write("WEBP", 8, "ascii");
  buf.write("VP8X", 12, "ascii");
  buf.writeUInt32LE(10, 16);
  buf[20] = 0x00;
  return buf;
}

describe("domain/media multi-format image & video detection", () => {
  it("detects GIF87a/GIF89a and AVIF images while rejecting raw HEIC, SVG, and HTML", () => {
    assert.equal(detectImageMime(buildMinimalGif("GIF87a")), "image/gif");
    assert.equal(detectImageMime(buildMinimalGif("GIF89a")), "image/gif");
    assert.equal(detectImageMime(buildAvifWithIspe()), "image/avif");
    assert.equal(detectImageMime(buildFtyp("heic", ["mif1"])), null);
    assert.equal(detectImageMime(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'></svg>")), null);
    assert.equal(detectImageMime(Buffer.from("<html><body>xss</body></html>")), null);
  });

  it("sanitizes GIF preserving animation bytes and reads AVIF ispe dimensions", async () => {
    const gif = buildMinimalGif("GIF89a", 120, 90);
    const gifRes = await sanitizeAndCompressImage(gif, { maxBytes: MAX_POST_IMAGE_BYTES });
    assert.equal(gifRes.mimeType, "image/gif");
    assert.equal(gifRes.width, 120);
    assert.equal(gifRes.height, 90);
    assert.equal(gifRes.buffer.equals(gif), true);

    const avif = buildAvifWithIspe(800, 600);
    const avifRes = await sanitizeAndCompressImage(avif, { maxBytes: MAX_POST_IMAGE_BYTES });
    assert.equal(avifRes.mimeType, "image/avif");
    assert.equal(avifRes.width, 800);
    assert.equal(avifRes.height, 600);

    await assert.rejects(
      () => sanitizeAndCompressImage(buildFtyp("heic", ["mif1"])),
      ImageValidationError,
    );
  });

  it("detects MP4, MOV, 3GP, WebM, MKV, and OGG video containers from magic bytes", () => {
    assert.equal(detectMediaMimeFromBytes(buildFtyp("isom", ["mp42"])), "video/mp4");
    assert.equal(detectMediaMimeFromBytes(buildFtyp("M4V ", ["mp42"])), "video/mp4");
    assert.equal(detectMediaMimeFromBytes(buildFtyp("qt  ", ["qt  "])), "video/quicktime");
    assert.equal(detectMediaMimeFromBytes(buildFtyp("3gp5", ["isom"])), "video/3gpp");
    assert.equal(detectMediaMimeFromBytes(buildEbml("webm")), "video/webm");
    assert.equal(detectMediaMimeFromBytes(buildEbml("matroska")), "video/x-matroska");
    assert.equal(detectMediaMimeFromBytes(Buffer.from("OggS\x00\x02\x00\x00\x00\x00\x00\x00", "binary")), "video/ogg");
    assert.equal(detectMediaMimeFromBytes(Buffer.from("%PDF-1.7\n%fake", "ascii")), null);
  });

  it("enforces MIME compatibility within container families and blocks image/video swaps", () => {
    assert.equal(isDetectedMimeCompatible("video/mp4", "video/quicktime"), true);
    assert.equal(isDetectedMimeCompatible("video/webm", "video/x-matroska"), true);
    assert.equal(isDetectedMimeCompatible("image/jpeg", "image/jpeg"), true);
    assert.equal(isDetectedMimeCompatible("image/jpeg", "video/mp4"), false);
    assert.equal(isDetectedMimeCompatible("video/mp4", "image/avif"), false);
    assert.equal(isDetectedMimeCompatible("image/gif", "image/png"), false);
  });

  it("normalizes MIME aliases, extensions, limits, durations, and sizes", () => {
    assert.equal(normalizeRequestedMediaMime("image/jpg"), "image/jpeg");
    assert.equal(normalizeRequestedMediaMime("video/x-m4v"), "video/mp4");
    assert.equal(normalizeRequestedMediaMime("", "clip.MOV"), "video/quicktime");
    assert.equal(normalizeRequestedMediaMime("application/octet-stream", "movie.mkv"), "video/x-matroska");
    assert.equal(normalizeRequestedMediaMime("image/svg+xml", "bad.svg"), null);

    assert.equal(getExtensionForMediaMime("video/quicktime"), "mov");
    assert.equal(getExtensionForMediaMime("video/x-matroska"), "mkv");
    assert.equal(getExtensionForMediaMime("video/ogg"), "ogv");
    assert.equal(getExtensionForMediaMime("image/avif"), "avif");
    assert.equal(getExtensionForMediaMime("image/gif"), "gif");

    assert.equal(getMaxBytesForMediaKind("image"), MAX_POST_IMAGE_BYTES);
    assert.equal(getMaxBytesForMediaKind("video"), MAX_POST_VIDEO_BYTES);
    assert.equal(formatMediaDuration(7), "0:07");
    assert.equal(formatMediaDuration(65), "1:05");
    assert.equal(formatMediaDuration(3665), "1:01:05");
    assert.equal(formatMediaDuration(-1), null);
    assert.equal(formatMediaSize(2.5 * 1024 * 1024), "2.5 MB");
    assert.equal(formatMediaSize(512 * 1024), "512 KB");
  });
});

describe("client/media-file-core", () => {
  it("classifies images and videos accurately while blocking SVG", () => {
    assert.equal(isLikelyImageFile({ name: "photo.avif", type: "" }), true);
    assert.equal(isLikelyImageFile({ name: "photo.bmp", type: "" }), true);
    assert.equal(isLikelyImageFile({ name: "photo.heic", type: "application/octet-stream" }), true);
    assert.equal(isLikelyImageFile({ name: "icon.svg", type: "image/svg+xml" }), false);
    assert.equal(classifySelectedMediaFile({ name: "vector.svg", type: "" }), null);

    assert.equal(isLikelyVideoFile({ name: "trip.mov", type: "" }), true);
    assert.equal(isLikelyVideoFile({ name: "clip.mkv", type: "application/octet-stream" }), true);
    assert.equal(classifySelectedMediaFile({ name: "clip.mp4", type: "video/mp4" }), "video");
    assert.equal(resolveClientVideoMime({ name: "clip.m4v", type: "video/x-m4v" }), "video/mp4");
  });

  it("detects animated WebP vs static WebP via VP8X flag", () => {
    assert.equal(isAnimatedWebpBytes(buildAnimatedWebp()), true);
    assert.equal(isAnimatedWebpBytes(buildStaticWebp()), false);
  });
});

describe("storage/r2 dynamic object keys & migration 0023 contract", () => {
  it("builds post object keys with sanitized extensions and defaults to jpg", () => {
    assert.equal(buildPostPhotoObjectKey("g1", "p1"), "posts/g1/post_p1.jpg");
    assert.equal(buildPostPhotoObjectKey("g1", "p1", "mp4"), "posts/g1/post_p1.mp4");
    assert.equal(buildPostPhotoObjectKey("g1", "p1", "MOV!"), "posts/g1/post_p1.mov");
    assert.equal(buildPostPhotoObjectKey("g1", "p1", "gif"), "posts/g1/post_p1.gif");
  });

  it("migration 0023 defines media_type, duration_seconds, and 15MB/100MB size constraints", () => {
    const sqlPath = path.resolve(
      process.cwd(),
      "supabase/migrations/0023_media_formats_and_video.sql",
    );
    const sql = fs.readFileSync(sqlPath, "utf8");
    assert.match(sql, /add column if not exists media_type text not null default 'image'/i);
    assert.match(sql, /add column if not exists duration_seconds integer/i);
    assert.match(sql, /add column if not exists expected_mime_type text not null default 'image\/jpeg'/i);
    assert.match(sql, /15728640/);
    assert.match(sql, /104857600/);
    assert.match(sql, /notify pgrst, 'reload schema'/i);
  });
});

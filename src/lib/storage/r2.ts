import { AwsClient } from "aws4fetch";
import { AppError } from "../data/repository";
import { buildPostPhotoObjectKey } from "../domain/media";
import { getR2Config, type R2Config } from "../env";
import { createR2HealthChecker, type R2HealthStatus } from "./r2-health-core";

export { buildPostPhotoObjectKey };
export type { R2HealthStatus };

const runR2HealthCheck = createR2HealthChecker();

const globalForR2 = globalThis as unknown as {
  __tddR2AwsClient?: { cacheKey: string; client: AwsClient; cfg: R2Config };
};

function getR2Client(): { client: AwsClient; cfg: R2Config } {
  const cfg = getR2Config();
  if (!cfg) {
    throw new AppError(
      "R2_NOT_CONFIGURED",
      "Chưa cấu hình Cloudflare R2 (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME).",
      500,
    );
  }

  const cacheKey = `${cfg.accountId}:${cfg.accessKeyId}:${cfg.bucketName}`;
  if (globalForR2.__tddR2AwsClient?.cacheKey === cacheKey) {
    return { client: globalForR2.__tddR2AwsClient.client, cfg };
  }

  const client = new AwsClient({
    accessKeyId: cfg.accessKeyId,
    secretAccessKey: cfg.secretAccessKey,
    service: "s3",
    region: "auto",
  });

  globalForR2.__tddR2AwsClient = { cacheKey, client, cfg };
  return { client, cfg };
}

function buildR2ObjectUrl(cfg: R2Config, objectKey: string): string {
  const encodedBucket = encodeURIComponent(cfg.bucketName);
  const encodedKey = objectKey
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  return `https://${cfg.accountId}.r2.cloudflarestorage.com/${encodedBucket}/${encodedKey}`;
}

/**
 * Quy ước đặt tên ảnh đại diện người dùng trên R2:
 *   avatars/avatar_<userId>_<timestamp>.jpg
 */
export function buildAvatarObjectKey(userId: string): string {
  return `avatars/avatar_${userId}_${Date.now()}.jpg`;
}

/**
 * Quy ước đặt tên ảnh đại diện gốc mặc định (ví dụ ảnh Google) trên R2:
 *   avatars/default_<userId>_<timestamp>.jpg
 */
export function buildDefaultAvatarObjectKey(userId: string): string {
  return `avatars/default_${userId}_${Date.now()}.jpg`;
}

/**
 * Quy ước đặt tên ảnh thumbnail (640px) của bài đăng trên R2:
 *   thumbs/<groupId>/thumb_<photoId>.jpg
 */
export function buildPostThumbObjectKey(
  groupId: string,
  photoId: string,
): string {
  return `thumbs/${groupId}/thumb_${photoId}.jpg`;
}

/**
 * Quy ước đặt tên ảnh bìa phòng trên R2:
 *   covers/<groupId>/cover_<timestamp>.jpg
 */
export function buildCoverObjectKey(groupId: string): string {
  return `covers/${groupId}/cover_${Date.now()}.jpg`;
}

/**
 * Quy ước đặt tên ảnh banner mùa lễ sinh bởi Gemini trên R2:
 *   seasonal/<eventId>/banner_<revisionId>.<ext>
 */
export function buildSeasonalBannerObjectKey(
  eventId: string,
  revisionId: string,
  ext: "jpg" | "png" | "webp" = "jpg",
): string {
  return `seasonal/${eventId}/banner_${revisionId}.${ext}`;
}

export async function uploadBufferToR2(
  objectKey: string,
  buffer: Buffer,
  contentType: string = "image/jpeg",
): Promise<void> {
  const { client, cfg } = getR2Client();
  const url = buildR2ObjectUrl(cfg, objectKey);
  const bodyBytes = new Uint8Array(buffer);
  const headers = {
    "Content-Type": contentType,
    "Cache-Control": "private, max-age=3600",
  };

  const signed = await client.sign(url, {
    method: "PUT",
    headers,
    body: bodyBytes,
  });

  // Để runtime Fetch tự tính Content-Length cho body Uint8Array, tránh bị ghép thành "N, N"
  // khiến dispatcher undici của wrangler báo lỗi UND_ERR_INVALID_ARG.
  const uploadHeaders = new Headers(signed.headers);
  uploadHeaders.delete("content-length");

  const res = await fetch(signed.url, {
    method: "PUT",
    headers: uploadHeaders,
    body: bodyBytes,
    cache: "no-store",
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    console.error("[R2_UPLOAD_FAILED]", {
      status: res.status,
      objectKey,
      body: errText.slice(0, 500),
    });
    throw new AppError("R2_UPLOAD_FAILED", "Không thể tải ảnh lên Cloudflare R2.", 502);
  }
}

export async function deleteObjectFromR2(objectKey: string): Promise<void> {
  if (!objectKey) return;
  const cfg = getR2Config();
  if (!cfg) return;

  const { client } = getR2Client();
  const url = buildR2ObjectUrl(cfg, objectKey);
  const signed = await client.sign(url, { method: "DELETE" });
  const res = await fetch(signed.url, {
    method: "DELETE",
    headers: signed.headers,
    cache: "no-store",
  });

  if (!res.ok && res.status !== 404) {
    const errText = await res.text().catch(() => "");
    console.error("[R2_DELETE_FAILED]", {
      status: res.status,
      objectKey,
      body: errText.slice(0, 500),
    });
    throw new AppError("R2_DELETE_FAILED", "Không thể xóa ảnh trên Cloudflare R2.", 502);
  }
}

export interface BatchR2DeleteResult {
  succeeded: string[];
  failed: Array<{ key: string; error: string }>;
}

export async function deleteObjectsFromR2WithResult(
  objectKeys: Iterable<string>,
  batchSize: number = 10,
): Promise<BatchR2DeleteResult> {
  const unique = Array.from(new Set(Array.from(objectKeys).filter(Boolean)));
  if (unique.length === 0) return { succeeded: [], failed: [] };

  const succeeded: string[] = [];
  const failed: Array<{ key: string; error: string }> = [];
  const safeBatchSize = Math.max(1, Math.min(25, Math.floor(batchSize)));

  for (let i = 0; i < unique.length; i += safeBatchSize) {
    const slice = unique.slice(i, i + safeBatchSize);
    const settled = await Promise.allSettled(slice.map((k) => deleteObjectFromR2(k)));
    for (let j = 0; j < settled.length; j += 1) {
      const outcome = settled[j];
      const key = slice[j];
      if (outcome.status === "fulfilled") {
        succeeded.push(key);
      } else {
        const message =
          outcome.reason instanceof Error
            ? outcome.reason.message
            : String(outcome.reason ?? "R2 delete failed");
        failed.push({ key, error: message });
        console.error("[R2_BATCH_DELETE_ITEM_FAILED]", { key, error: message });
      }
    }
  }

  return { succeeded, failed };
}

export async function deleteObjectsFromR2InBatches(
  objectKeys: Iterable<string>,
  batchSize: number = 10,
): Promise<void> {
  const result = await deleteObjectsFromR2WithResult(objectKeys, batchSize);
  if (result.failed.length > 0) {
    console.error("[R2_BATCH_DELETE_PARTIAL_FAILURE]", {
      succeededCount: result.succeeded.length,
      failedCount: result.failed.length,
    });
  }
}

export async function readR2ObjectHeadBytes(
  objectKey: string,
  maxBytes: number = 64,
): Promise<Buffer | null> {
  if (!objectKey) return null;
  const cfg = getR2Config();
  if (!cfg) return null;

  const safeMax = Math.max(12, Math.min(4096, Math.floor(maxBytes)));
  const { client } = getR2Client();
  const url = buildR2ObjectUrl(cfg, objectKey);
  const signed = await client.sign(url, {
    method: "GET",
    headers: {
      Range: `bytes=0-${safeMax - 1}`,
    },
  });
  const res = await fetch(signed.url, {
    method: "GET",
    headers: signed.headers,
    cache: "no-store",
  });
  if (res.status === 404) return null;
  if (!res.ok && res.status !== 206) {
    console.error("[R2_RANGE_READ_FAILED]", { status: res.status, objectKey });
    throw new AppError("R2_READ_FAILED", "Không thể kiểm tra nội dung ảnh trên Cloudflare R2.", 502);
  }
  const ab = await res.arrayBuffer();
  return Buffer.from(ab.slice(0, safeMax));
}

function resolvePresignedBucket(expiresInSeconds: number): {
  datetime: string;
  effectiveExpiresSeconds: number;
} {
  const safeExpires = Math.max(60, Math.floor(expiresInSeconds));
  // Làm tròn X-Amz-Date xuống khung cố định (10 phút với avatar/cover, 2 phút với ảnh bài đăng)
  // để URL giữ nguyên giữa các lần chuyển trang, tận dụng HTTP cache của trình duyệt.
  const bucketSeconds = safeExpires >= 1800 ? 600 : 120;
  const nowSeconds = Math.floor(Date.now() / 1000);
  const snappedSeconds = nowSeconds - (nowSeconds % bucketSeconds);
  const datetime = new Date(snappedSeconds * 1000)
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");

  return {
    datetime,
    effectiveExpiresSeconds: safeExpires + bucketSeconds,
  };
}

export async function createPresignedR2Url(
  objectKey: string,
  expiresInSeconds: number = 180,
  options?: { downloadFilename?: string | null },
): Promise<string> {
  if (!objectKey) return "";
  const cfg = getR2Config();
  if (!cfg) return "";

  const { client } = getR2Client();
  const { datetime, effectiveExpiresSeconds } = resolvePresignedBucket(expiresInSeconds);
  const url = new URL(buildR2ObjectUrl(cfg, objectKey));
  url.searchParams.set("X-Amz-Expires", String(effectiveExpiresSeconds));
  if (options?.downloadFilename) {
    const safeName =
      options.downloadFilename.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 100) || "media";
    url.searchParams.set(
      "response-content-disposition",
      `attachment; filename="${safeName}"`,
    );
  }

  const signed = await client.sign(new Request(url.toString(), { method: "GET" }), {
    aws: { signQuery: true, datetime },
  });
  return signed.url;
}

export async function createPresignedR2PutUrl(
  objectKey: string,
  contentType: string = "image/jpeg",
  expiresInSeconds: number = 120,
): Promise<string> {
  if (!objectKey) return "";
  const cfg = getR2Config();
  if (!cfg) {
    throw new AppError(
      "R2_NOT_CONFIGURED",
      "Chưa cấu hình Cloudflare R2 (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME).",
      500,
    );
  }

  const { client } = getR2Client();
  const url = new URL(buildR2ObjectUrl(cfg, objectKey));
  url.searchParams.set("X-Amz-Expires", String(Math.max(30, Math.floor(expiresInSeconds))));

  const signed = await client.sign(
    new Request(url.toString(), {
      method: "PUT",
      headers: {
        "Content-Type": contentType,
      },
    }),
    { aws: { signQuery: true } },
  );
  return signed.url;
}

export async function headObjectFromR2(
  objectKey: string,
): Promise<{ contentLength: number; contentType: string | null } | null> {
  if (!objectKey) return null;
  const cfg = getR2Config();
  if (!cfg) return null;

  const { client } = getR2Client();
  const url = buildR2ObjectUrl(cfg, objectKey);
  const signed = await client.sign(url, { method: "HEAD" });
  const res = await fetch(signed.url, {
    method: "HEAD",
    headers: signed.headers,
    cache: "no-store",
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    console.error("[R2_HEAD_FAILED]", { status: res.status, objectKey });
    throw new AppError("R2_HEAD_FAILED", "Không thể xác minh ảnh trên Cloudflare R2.", 502);
  }
  const lengthRaw = res.headers.get("content-length");
  const contentLength = lengthRaw ? Number(lengthRaw) : 0;
  return {
    contentLength: Number.isFinite(contentLength) ? contentLength : 0,
    contentType: res.headers.get("content-type"),
  };
}

/**
 * Kiểm tra khả năng truy cập thực tế tới bucket Cloudflare R2 bằng HEAD chỉ đọc (không tạo file rác).
 * Cache ngắn hạn 60s để tránh phát sinh request R2 không cần thiết khi UptimeRobot ping liên tục.
 */
export async function checkR2BucketHealth(options?: {
  timeoutMs?: number;
  cacheTtlMs?: number;
  bypassCache?: boolean;
}): Promise<R2HealthStatus> {
  const cfg = getR2Config();
  if (!cfg) {
    return "unconfigured";
  }

  return runR2HealthCheck({
    cacheKey: `${cfg.accountId}:${cfg.accessKeyId}:${cfg.bucketName}`,
    timeoutMs: options?.timeoutMs ?? 2_500,
    cacheTtlMs: options?.cacheTtlMs ?? 60_000,
    bypassCache: options?.bypassCache,
    probe: async (timeoutMs) => {
      const { client } = getR2Client();
      const bucketUrl = `https://${cfg.accountId}.r2.cloudflarestorage.com/${encodeURIComponent(cfg.bucketName)}`;
      const signed = await client.sign(bucketUrl, { method: "HEAD" });
      const res = await fetch(signed.url, {
        method: "HEAD",
        headers: signed.headers,
        cache: "no-store",
        signal: AbortSignal.timeout(timeoutMs),
      });
      return res.status;
    },
  });
}

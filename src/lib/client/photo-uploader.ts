"use client";

import type { DirectPhotoUploadTicket } from "@/lib/data/repository";
import { inferMediaTypeFromMime, normalizeRequestedMediaMime } from "@/lib/domain/media";
import type { LunchPhoto } from "@/lib/domain/types";
import type { PreparedPhotoPair } from "./image-compress";
import type { PreparedMediaPayload } from "./video-prepare";

class DirectUploadUnavailableError extends Error {
  constructor() {
    super("Direct R2 upload unavailable");
  }
}

export class UploadAbortedError extends Error {
  constructor() {
    super("Đã hủy tải ảnh.");
    this.name = "AbortError";
  }
}

// Nếu R2 chưa bật CORS PUT từ trình duyệt, tạm chuyển ảnh kế tiếp sang fallback multipart trong 60s.
// Không khóa cả phiên để tránh tụt sang Worker khi người dùng chỉ rớt Wi-Fi thoáng qua.
const DIRECT_R2_COOLDOWN_MS = 60_000;
let directR2DisabledUntil = 0;

export interface PendingCommitState {
  ticket: DirectPhotoUploadTicket;
  thumbUploaded: boolean;
}

export interface UploadPreparedPhotoParams {
  groupId: string;
  prepared: PreparedPhotoPair | PreparedMediaPayload;
  caption?: string;
  locationLabel?: string;
  locationLat?: number | null;
  locationLng?: number | null;
  signal?: AbortSignal;
  /** Nếu lần trước PUT đã xong nhưng commit rớt mạng, truyền lại để commit idempotent không phải PUT lại. */
  existingCommit?: PendingCommitState | null;
  onTicketCreated?: (ticket: DirectPhotoUploadTicket) => void;
  onPutCompleted?: (state: PendingCommitState) => void;
  onProgress?: (fraction: number) => void;
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) {
    throw new UploadAbortedError();
  }
}

function sendAbortTicketBeacon(groupId: string, photoId: string) {
  if (!groupId || !photoId) return;
  void fetch(
    `/api/groups/${groupId}/photos/presign?photoId=${encodeURIComponent(photoId)}`,
    { method: "DELETE", keepalive: true },
  ).catch(() => {});
}

function putFilePresigned(
  uploadUrl: string,
  file: File,
  contentType: string,
  onProgress?: (loaded: number, total: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new UploadAbortedError());
      return;
    }

    const xhr = new XMLHttpRequest();
    xhr.open("PUT", uploadUrl);
    xhr.setRequestHeader("Content-Type", contentType || file.type || "application/octet-stream");

    const onAbortSignal = () => xhr.abort();
    signal?.addEventListener("abort", onAbortSignal, { once: true });

    const cleanup = () => {
      signal?.removeEventListener("abort", onAbortSignal);
    };

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) {
        onProgress(ev.loaded, ev.total);
      }
    };

    xhr.onload = () => {
      cleanup();
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(file.size, file.size);
        resolve();
      } else {
        reject(new Error(`Tải ảnh trực tiếp lên R2 thất bại (${xhr.status}).`));
      }
    };

    xhr.onerror = () => {
      cleanup();
      reject(new DirectUploadUnavailableError());
    };
    xhr.onabort = () => {
      cleanup();
      reject(new UploadAbortedError());
    };
    xhr.send(file);
  });
}

function postMultipartFallback(params: UploadPreparedPhotoParams): Promise<LunchPhoto> {
  const {
    groupId,
    prepared,
    caption,
    locationLabel,
    locationLat,
    locationLng,
    onProgress,
    signal,
  } = params;

  const formData = new FormData();
  formData.append("file", prepared.full.file);
  if (prepared.thumb.file !== prepared.full.file) {
    formData.append("thumb", prepared.thumb.file);
  }
  if (caption) formData.append("caption", caption);
  if (locationLabel) formData.append("locationLabel", locationLabel);
  if (locationLat != null && locationLng != null) {
    formData.append("locationLat", String(locationLat));
    formData.append("locationLng", String(locationLng));
  }

  return new Promise<LunchPhoto>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new UploadAbortedError());
      return;
    }

    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/groups/${groupId}/photos`);

    const onAbortSignal = () => xhr.abort();
    signal?.addEventListener("abort", onAbortSignal, { once: true });

    const cleanup = () => {
      signal?.removeEventListener("abort", onAbortSignal);
    };

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0 && onProgress) {
        onProgress(Math.min(0.92, (ev.loaded / ev.total) * 0.92));
      }
    };

    xhr.onload = () => {
      cleanup();
      try {
        const parsed = JSON.parse(xhr.responseText || "{}") as {
          photo?: LunchPhoto;
          error?: { message?: string };
        };
        if (xhr.status >= 200 && xhr.status < 300 && parsed.photo) {
          onProgress?.(1);
          resolve(parsed.photo);
        } else {
          reject(new Error(parsed.error?.message || "Tải ảnh thất bại."));
        }
      } catch {
        reject(new Error("Phản hồi từ máy chủ không hợp lệ."));
      }
    };

    xhr.onerror = () => {
      cleanup();
      reject(new Error("Mất kết nối khi tải ảnh."));
    };
    xhr.onabort = () => {
      cleanup();
      reject(new UploadAbortedError());
    };
    xhr.send(formData);
  });
}

async function commitUploadedTicket(params: {
  groupId: string;
  ticket: DirectPhotoUploadTicket;
  includeThumb: boolean;
  mimeType: string;
  mediaType: "image" | "video";
  durationSeconds?: number | null;
  width: number;
  height: number;
  caption?: string;
  locationLabel?: string;
  locationLat?: number | null;
  locationLng?: number | null;
  signal?: AbortSignal;
}): Promise<LunchPhoto> {
  const {
    groupId,
    ticket,
    includeThumb,
    mimeType,
    mediaType,
    durationSeconds,
    width,
    height,
    caption,
    locationLabel,
    locationLat,
    locationLng,
    signal,
  } = params;

  const commitRes = await fetch(`/api/groups/${groupId}/photos`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      photoId: ticket.photoId,
      objectKey: ticket.objectKey,
      thumbKey: includeThumb ? ticket.thumbKey : null,
      mimeType,
      mediaType,
      durationSeconds: mediaType === "video" ? durationSeconds ?? null : null,
      width: width > 0 ? width : null,
      height: height > 0 ? height : null,
      caption: caption || null,
      locationLabel: locationLabel || null,
      locationLat: locationLat ?? null,
      locationLng: locationLng ?? null,
    }),
    signal,
  });

  const commitJson = (await commitRes.json().catch(() => ({}))) as {
    photo?: LunchPhoto;
    error?: { message?: string };
  };
  if (!commitRes.ok || !commitJson.photo) {
    throw new Error(commitJson.error?.message || "Không thể lưu thông tin tệp.");
  }

  return commitJson.photo;
}

async function tryDirectR2Upload(params: UploadPreparedPhotoParams): Promise<LunchPhoto> {
  const {
    groupId,
    prepared,
    caption,
    locationLabel,
    locationLat,
    locationLng,
    signal,
    existingCommit,
    onTicketCreated,
    onPutCompleted,
    onProgress,
  } = params;

  throwIfAborted(signal);

  const resolvedMime =
    prepared.mimeType ??
    normalizeRequestedMediaMime(prepared.full.file.type, prepared.full.file.name) ??
    "image/jpeg";
  const resolvedMediaType = prepared.mediaType ?? inferMediaTypeFromMime(resolvedMime);

  // Nếu đã PUT xong ở lần thử trước và chỉ rớt mạng lúc commit -> commit lại idempotent
  if (existingCommit) {
    onProgress?.(0.88);
    const photo = await commitUploadedTicket({
      groupId,
      ticket: existingCommit.ticket,
      includeThumb: existingCommit.thumbUploaded,
      mimeType: existingCommit.ticket.contentType || resolvedMime,
      mediaType: existingCommit.ticket.mediaType || resolvedMediaType,
      durationSeconds: prepared.durationSeconds ?? null,
      width: prepared.full.width,
      height: prepared.full.height,
      caption,
      locationLabel,
      locationLat,
      locationLng,
      signal,
    });
    onProgress?.(1);
    return photo;
  }

  const hasSeparateThumb =
    "hasSeparateThumb" in prepared
      ? Boolean(prepared.hasSeparateThumb) && prepared.thumb.file !== prepared.full.file
      : prepared.thumb.file !== prepared.full.file;

  const presignRes = await fetch(`/api/groups/${groupId}/photos/presign`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      sizeBytes: prepared.full.file.size,
      thumbSizeBytes: hasSeparateThumb ? prepared.thumb.file.size : null,
      mimeType: resolvedMime,
      mediaType: resolvedMediaType,
      fileName: prepared.full.file.name,
    }),
    signal,
  });
  if (!presignRes.ok) {
    const errJson = (await presignRes.json().catch(() => ({}))) as {
      error?: { message?: string };
    };
    throw new Error(
      errJson.error?.message ||
        (resolvedMediaType === "video"
          ? "Không thể tạo phiên tải video."
          : "Không thể tạo phiên tải ảnh."),
    );
  }

  const ticket = (await presignRes.json()) as DirectPhotoUploadTicket;
  onTicketCreated?.(ticket);
  onProgress?.(0.08);

  const totalBytes =
    prepared.full.file.size +
    (hasSeparateThumb && ticket.thumbUploadUrl ? prepared.thumb.file.size : 0);
  let fullLoaded = 0;
  let thumbLoaded = 0;
  const reportPutProgress = () => {
    if (!onProgress || totalBytes <= 0) return;
    const ratio = Math.min(1, (fullLoaded + thumbLoaded) / totalBytes);
    onProgress(0.08 + ratio * 0.8);
  };

  let fullUploaded = false;
  let thumbUploaded = false;

  const putResults = await Promise.allSettled([
    putFilePresigned(
      ticket.uploadUrl,
      prepared.full.file,
      ticket.contentType || resolvedMime,
      (loaded) => {
        fullLoaded = loaded;
        reportPutProgress();
      },
      signal,
    ).then(() => {
      fullUploaded = true;
    }),
    hasSeparateThumb && ticket.thumbUploadUrl
      ? putFilePresigned(
          ticket.thumbUploadUrl,
          prepared.thumb.file,
          ticket.thumbContentType || "image/jpeg",
          (loaded) => {
            thumbLoaded = loaded;
            reportPutProgress();
          },
          signal,
        ).then(() => {
          thumbUploaded = true;
        })
      : Promise.resolve(),
  ]);

  const fullOutcome = putResults[0];
  const thumbOutcome = putResults[1];

  // Nếu người dùng chủ động hủy -> dọn ticket dở dang và báo Abort
  if (signal?.aborted) {
    sendAbortTicketBeacon(groupId, ticket.photoId);
    throw new UploadAbortedError();
  }

  // Nếu tệp gốc thất bại -> dọn ticket dở dang trên R2
  if (fullOutcome.status === "rejected") {
    sendAbortTicketBeacon(groupId, ticket.photoId);
    throw fullOutcome.reason;
  }

  // Nếu tệp gốc THÀNH CÔNG nhưng thumb bị lỗi (không phải abort) -> vẫn commit tệp gốc không kèm thumb
  if (thumbOutcome.status === "rejected" && thumbOutcome.reason instanceof UploadAbortedError) {
    sendAbortTicketBeacon(groupId, ticket.photoId);
    throw thumbOutcome.reason;
  }

  if (fullUploaded) {
    onPutCompleted?.({ ticket, thumbUploaded });
  }

  const photo = await commitUploadedTicket({
    groupId,
    ticket,
    includeThumb: thumbUploaded,
    mimeType: ticket.contentType || resolvedMime,
    mediaType: ticket.mediaType || resolvedMediaType,
    durationSeconds: prepared.durationSeconds ?? null,
    width: prepared.full.width,
    height: prepared.full.height,
    caption,
    locationLabel,
    locationLat,
    locationLng,
    signal,
  });

  onProgress?.(1);
  return photo;
}

export async function uploadPreparedPhoto(
  params: UploadPreparedPhotoParams,
): Promise<LunchPhoto> {
  const resolvedMime =
    params.prepared.mimeType ??
    normalizeRequestedMediaMime(params.prepared.full.file.type, params.prepared.full.file.name);
  const resolvedMediaType =
    params.prepared.mediaType ?? (resolvedMime ? inferMediaTypeFromMime(resolvedMime) : "image");

  // Video BẮT BUỘC đi thẳng lên Cloudflare R2 — tuyệt đối không fallback multipart qua Worker (tránh OOM 100 MB).
  if (resolvedMediaType === "video") {
    try {
      return await tryDirectR2Upload(params);
    } catch (err) {
      if (err instanceof DirectUploadUnavailableError) {
        throw new Error(
          "Không thể tải video trực tiếp lên Cloudflare R2. Vui lòng kiểm tra kết nối mạng hoặc cấu hình CORS của R2.",
        );
      }
      throw err;
    }
  }

  const isOnline = typeof navigator === "undefined" || navigator.onLine !== false;
  const canUseDirectPut = Date.now() >= directR2DisabledUntil && Boolean(resolvedMime);

  if (canUseDirectPut) {
    try {
      const result = await tryDirectR2Upload(params);
      directR2DisabledUntil = 0;
      return result;
    } catch (err) {
      if (!(err instanceof DirectUploadUnavailableError)) {
        throw err;
      }
      if (!isOnline) {
        throw new Error("Mất kết nối mạng khi tải ảnh lên. Vui lòng kiểm tra Wi-Fi/4G và thử lại.");
      }
      directR2DisabledUntil = Date.now() + DIRECT_R2_COOLDOWN_MS;
    }
  }

  return postMultipartFallback(params);
}

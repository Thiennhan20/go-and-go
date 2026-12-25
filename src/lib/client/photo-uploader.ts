"use client";

import type { DirectPhotoUploadTicket } from "@/lib/data/repository";
import type { LunchPhoto } from "@/lib/domain/types";
import type { PreparedPhotoPair } from "./image-compress";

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

// Nếu R2 chưa bật CORS PUT từ trình duyệt, đánh dấu để các ảnh kế tiếp đi thẳng fallback multipart
let directR2UnavailableForSession = false;

export interface PendingCommitState {
  ticket: DirectPhotoUploadTicket;
  thumbUploaded: boolean;
}

export interface UploadPreparedPhotoParams {
  groupId: string;
  prepared: PreparedPhotoPair;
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
    xhr.setRequestHeader("Content-Type", file.type || "image/jpeg");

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
    throw new Error(commitJson.error?.message || "Không thể lưu thông tin ảnh.");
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

  // Nếu đã PUT xong ở lần thử trước và chỉ rớt mạng lúc commit -> commit lại idempotent
  if (existingCommit) {
    onProgress?.(0.88);
    const photo = await commitUploadedTicket({
      groupId,
      ticket: existingCommit.ticket,
      includeThumb: existingCommit.thumbUploaded,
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

  const hasSeparateThumb = prepared.thumb.file !== prepared.full.file;

  const presignRes = await fetch(`/api/groups/${groupId}/photos/presign`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      sizeBytes: prepared.full.file.size,
      thumbSizeBytes: hasSeparateThumb ? prepared.thumb.file.size : null,
    }),
    signal,
  });
  if (!presignRes.ok) {
    const errJson = (await presignRes.json().catch(() => ({}))) as {
      error?: { message?: string };
    };
    throw new Error(errJson.error?.message || "Không thể tạo phiên tải ảnh.");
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

  // Nếu ảnh gốc thất bại -> dọn ticket dở dang trên R2
  if (fullOutcome.status === "rejected") {
    sendAbortTicketBeacon(groupId, ticket.photoId);
    throw fullOutcome.reason;
  }

  // Nếu ảnh gốc THÀNH CÔNG nhưng thumb bị lỗi (không phải abort) -> vẫn commit ảnh gốc không kèm thumb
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
  // Nếu ảnh chưa được nén thành JPEG (ví dụ browser trả raw PNG/WebP), đi thẳng multipart
  // để server sanitize EXIF & MIME nhất quán, tránh lỗi 403 SigV4 Content-Type trên R2 PUT.
  const fullMime = params.prepared.full.file.type || "image/jpeg";
  const thumbMime = params.prepared.thumb.file.type || "image/jpeg";
  const canUseDirectPut =
    !directR2UnavailableForSession &&
    fullMime === "image/jpeg" &&
    thumbMime === "image/jpeg";

  if (canUseDirectPut) {
    try {
      return await tryDirectR2Upload(params);
    } catch (err) {
      if (!(err instanceof DirectUploadUnavailableError)) {
        throw err;
      }
      directR2UnavailableForSession = true;
    }
  }

  return postMultipartFallback(params);
}

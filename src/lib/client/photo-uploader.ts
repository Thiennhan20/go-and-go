"use client";

import type { DirectPhotoUploadTicket } from "@/lib/data/repository";
import type { LunchPhoto } from "@/lib/domain/types";
import type { PreparedPhotoPair } from "./image-compress";

class DirectUploadUnavailableError extends Error {
  constructor() {
    super("Direct R2 upload unavailable");
  }
}

// Nếu R2 chưa bật CORS PUT từ trình duyệt, đánh dấu để các ảnh kế tiếp đi thẳng fallback multipart
let directR2UnavailableForSession = false;

export interface UploadPreparedPhotoParams {
  groupId: string;
  pollId: string;
  prepared: PreparedPhotoPair;
  caption?: string;
  locationLabel?: string;
  locationLat?: number | null;
  locationLng?: number | null;
  onProgress?: (fraction: number) => void;
}

function putFilePresigned(
  uploadUrl: string,
  file: File,
  onProgress?: (loaded: number, total: number) => void,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", uploadUrl);
    xhr.setRequestHeader("Content-Type", file.type || "image/jpeg");

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) {
        onProgress(ev.loaded, ev.total);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(file.size, file.size);
        resolve();
      } else {
        reject(new Error(`Tải ảnh trực tiếp lên R2 thất bại (${xhr.status}).`));
      }
    };

    xhr.onerror = () => reject(new DirectUploadUnavailableError());
    xhr.onabort = () => reject(new Error("Đã hủy tải ảnh."));
    xhr.send(file);
  });
}

function postMultipartFallback(params: UploadPreparedPhotoParams): Promise<LunchPhoto> {
  const { groupId, pollId, prepared, caption, locationLabel, locationLat, locationLng, onProgress } =
    params;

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
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/groups/${groupId}/polls/${pollId}/photos`);

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0 && onProgress) {
        onProgress(Math.min(0.92, (ev.loaded / ev.total) * 0.92));
      }
    };

    xhr.onload = () => {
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

    xhr.onerror = () => reject(new Error("Mất kết nối khi tải ảnh."));
    xhr.send(formData);
  });
}

async function tryDirectR2Upload(params: UploadPreparedPhotoParams): Promise<LunchPhoto> {
  const { groupId, pollId, prepared, caption, locationLabel, locationLat, locationLng, onProgress } =
    params;
  const hasSeparateThumb = prepared.thumb.file !== prepared.full.file;

  const presignRes = await fetch(`/api/groups/${groupId}/polls/${pollId}/photos/presign`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      sizeBytes: prepared.full.file.size,
      thumbSizeBytes: hasSeparateThumb ? prepared.thumb.file.size : null,
    }),
  });
  if (!presignRes.ok) {
    const errJson = (await presignRes.json().catch(() => ({}))) as {
      error?: { message?: string };
    };
    throw new Error(errJson.error?.message || "Không thể tạo phiên tải ảnh.");
  }

  const ticket = (await presignRes.json()) as DirectPhotoUploadTicket;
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

  await Promise.all([
    putFilePresigned(ticket.uploadUrl, prepared.full.file, (loaded) => {
      fullLoaded = loaded;
      reportPutProgress();
    }),
    hasSeparateThumb && ticket.thumbUploadUrl
      ? putFilePresigned(ticket.thumbUploadUrl, prepared.thumb.file, (loaded) => {
          thumbLoaded = loaded;
          reportPutProgress();
        })
      : Promise.resolve(),
  ]);

  const commitRes = await fetch(`/api/groups/${groupId}/polls/${pollId}/photos`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      photoId: ticket.photoId,
      objectKey: ticket.objectKey,
      thumbKey: ticket.thumbKey,
      width: prepared.full.width > 0 ? prepared.full.width : null,
      height: prepared.full.height > 0 ? prepared.full.height : null,
      caption: caption || null,
      locationLabel: locationLabel || null,
      locationLat: locationLat ?? null,
      locationLng: locationLng ?? null,
    }),
  });

  const commitJson = (await commitRes.json().catch(() => ({}))) as {
    photo?: LunchPhoto;
    error?: { message?: string };
  };
  if (!commitRes.ok || !commitJson.photo) {
    throw new Error(commitJson.error?.message || "Không thể lưu thông tin ảnh.");
  }

  onProgress?.(1);
  return commitJson.photo;
}

export async function uploadPreparedPhoto(
  params: UploadPreparedPhotoParams,
): Promise<LunchPhoto> {
  if (!directR2UnavailableForSession) {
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


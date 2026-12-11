"use client";

import { Camera, Loader2, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { compressPhotoInBrowser, isLikelyImageFile } from "@/lib/client/image-compress";
import type { Profile } from "@/lib/domain/types";

interface AvatarUploadButtonProps {
  profile: Profile;
  onUpdated: (profile: Profile) => void;
}

async function compressAvatarInBrowser(file: File): Promise<File> {
  if (!isLikelyImageFile(file)) {
    return file;
  }
  if (typeof createImageBitmap === "undefined") {
    const compressed = await compressPhotoInBrowser(file, "avatar");
    return compressed.file;
  }
  try {
    const bitmap = await createImageBitmap(file);
    const minSide = Math.max(1, Math.min(bitmap.width, bitmap.height));
    const size = Math.min(384, minSide);
    const sx = Math.floor((bitmap.width - minSide) / 2);
    const sy = Math.floor((bitmap.height - minSide) / 2);

    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bitmap.close();
      return file;
    }
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, size, size);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, sx, sy, minSide, minSide, 0, 0, size, size);
    bitmap.close();

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.9),
    );
    if (!blob) return file;
    return new File([blob], "avatar.jpg", { type: "image/jpeg" });
  } catch {
    return file;
  }
}

export function AvatarUploadButton({ profile, onUpdated }: AvatarUploadButtonProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleFileChange(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const prepared = await compressAvatarInBrowser(file);
      const formData = new FormData();
      formData.append("file", prepared);
      const res = await fetch("/api/auth/avatar", {
        method: "POST",
        body: formData,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.profile) {
        setError(json.error?.message || "Không thể tải ảnh đại diện lên R2.");
        return;
      }
      onUpdated(json.profile as Profile);
    } catch {
      setError("Lỗi kết nối khi cập nhật ảnh đại diện.");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function handleRemove() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/avatar", { method: "DELETE" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.profile) {
        setError(json.error?.message || "Không thể xóa ảnh đại diện.");
        return;
      }
      onUpdated(json.profile as Profile);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <UserAvatar
          name={profile.displayName || profile.email}
          avatarUrl={profile.avatarUrl}
          size="lg"
        />
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          className="sr-only"
          onChange={(e) => handleFileChange(e.target.files?.[0])}
        />
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3.5 text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-60"
          >
            {busy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Camera className="h-3.5 w-3.5 text-[var(--accent-brick)]" aria-hidden="true" />
            )}
            <span>{profile.avatarUrl ? "Đổi ảnh đại diện" : "Tải ảnh đại diện"}</span>
          </button>

          {profile.avatarUrl && (
            <button
              type="button"
              disabled={busy}
              onClick={handleRemove}
              className="inline-flex min-h-10 items-center gap-1 rounded-xl border border-[var(--border-paper)] px-3 text-xs font-semibold text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)] disabled:opacity-60"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Gỡ</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <p role="alert" className="text-xs font-medium text-[var(--status-danger)]">
          {error}
        </p>
      )}
    </div>
  );
}


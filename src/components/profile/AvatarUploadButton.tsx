"use client";

import { Camera, Loader2, RotateCcw, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { compressAvatarSquareInBrowser } from "@/lib/client/image-compress";
import type { Profile } from "@/lib/domain/types";

interface AvatarUploadButtonProps {
  profile: Profile;
  onUpdated: (profile: Profile) => void;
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
      const prepared = await compressAvatarSquareInBrowser(file);
      const formData = new FormData();
      formData.append("file", prepared);
      const res = await fetch("/api/auth/avatar", {
        method: "POST",
        body: formData,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.profile) {
        setError(json.error?.message || "Không thể tải ảnh đại diện lên. Vui lòng thử lại.");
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
        setError(
          json.error?.message ||
            (profile.hasDefaultAvatar
              ? "Không thể khôi phục ảnh gốc."
              : "Không thể gỡ ảnh đại diện."),
        );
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

          {profile.hasCustomAvatar && (
            <button
              type="button"
              disabled={busy}
              onClick={handleRemove}
              title={
                profile.hasDefaultAvatar
                  ? "Xóa ảnh đã đổi và quay về ảnh gốc"
                  : "Gỡ ảnh đại diện để quay về mặc định"
              }
              className="inline-flex min-h-10 items-center gap-1 rounded-xl border border-[var(--border-paper)] px-3 text-xs font-semibold text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)] disabled:opacity-60"
            >
              {profile.hasDefaultAvatar ? (
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{profile.hasDefaultAvatar ? "Về ảnh gốc" : "Gỡ"}</span>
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


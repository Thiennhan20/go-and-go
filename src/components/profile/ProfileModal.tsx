"use client";

import { Camera, Check, Loader2, Pencil, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { ModalFrame } from "@/components/ui/ModalFrame";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { compressAvatarSquareInBrowser } from "@/lib/client/image-compress";
import { IMAGE_ONLY_ACCEPT } from "@/lib/client/media-file-core";
import { useBodyScrollLock } from "@/lib/client/use-body-scroll-lock";
import type { Profile } from "@/lib/domain/types";

interface ProfileModalProps {
  open: boolean;
  profile: Profile;
  onClose: () => void;
  onUpdated: (profile: Profile) => void;
}

export function ProfileModal({ open, profile, onClose, onUpdated }: ProfileModalProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [busyAction, setBusyAction] = useState<"upload" | "remove" | null>(null);
  const [avatarError, setAvatarError] = useState<string | null>(null);

  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(profile.displayName || "");
  const [savingName, setSavingName] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [nameSaved, setNameSaved] = useState(false);

  const busy = busyAction !== null;

  useBodyScrollLock(open);

  const handleClose = useCallback(() => {
    if (busy || savingName) return;
    setEditingName(false);
    setAvatarError(null);
    setNameError(null);
    onClose();
  }, [busy, savingName, onClose]);

  const cancelEditName = useCallback(() => {
    if (savingName) return;
    setNameDraft(profile.displayName || "");
    setNameError(null);
    setEditingName(false);
  }, [savingName, profile.displayName]);

  useEffect(() => {
    if (!open) {
      setEditingName(false);
      setAvatarError(null);
      setNameError(null);
    }
  }, [open]);

  useEffect(() => {
    if (!editingName) {
      setNameDraft(profile.displayName || "");
    }
  }, [profile.displayName, editingName]);

  useEffect(() => {
    return () => {
      if (savedTimerRef.current) {
        clearTimeout(savedTimerRef.current);
      }
    };
  }, []);

  if (!open) return null;

  async function handleFileChange(file: File | undefined) {
    if (!file) return;
    setBusyAction("upload");
    setAvatarError(null);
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
        setAvatarError(
          json.error?.message || "Không thể tải ảnh đại diện lên. Vui lòng thử lại.",
        );
        return;
      }
      onUpdated(json.profile as Profile);
    } catch (err) {
      setAvatarError(
        err instanceof Error && err.message
          ? err.message
          : "Lỗi kết nối khi cập nhật ảnh đại diện.",
      );
    } finally {
      setBusyAction(null);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function handleRemove() {
    setBusyAction("remove");
    setAvatarError(null);
    try {
      const res = await fetch("/api/auth/avatar", { method: "DELETE" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.profile) {
        setAvatarError(json.error?.message || "Không thể gỡ ảnh đại diện.");
        return;
      }
      onUpdated(json.profile as Profile);
    } catch {
      setAvatarError("Lỗi kết nối khi gỡ ảnh đại diện.");
    } finally {
      setBusyAction(null);
    }
  }

  function startEditName() {
    if (savedTimerRef.current) {
      clearTimeout(savedTimerRef.current);
      savedTimerRef.current = null;
    }
    setNameDraft(profile.displayName || "");
    setNameError(null);
    setNameSaved(false);
    setEditingName(true);
  }

  async function handleSaveName(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = nameDraft.trim();
    if (!trimmed) {
      setNameError("Vui lòng nhập tên hiển thị.");
      return;
    }
    if (trimmed === (profile.displayName || "").trim()) {
      setNameError(null);
      setEditingName(false);
      return;
    }

    setSavingName(true);
    setNameError(null);
    try {
      const res = await fetch("/api/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName: trimmed }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.profile) {
        setNameError(json.error?.message || "Không thể lưu tên hiển thị.");
        return;
      }
      onUpdated(json.profile as Profile);
      setEditingName(false);
      setNameSaved(true);
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
      savedTimerRef.current = setTimeout(() => {
        setNameSaved(false);
      }, 2500);
    } catch {
      setNameError("Lỗi kết nối khi lưu tên hiển thị.");
    } finally {
      setSavingName(false);
    }
  }

  const avatarActionLabel = profile.avatarUrl ? "Đổi ảnh" : "Tải ảnh lên";

  return (
    <ModalFrame
      titleId="profile-modal-title"
      size="md"
      onClose={editingName ? cancelEditName : handleClose}
      onBackdropClick={handleClose}
      disableDismiss={busy || savingName}
    >
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-paper)] px-5 py-3.5">
        <h2 id="profile-modal-title" className="text-base font-bold text-[var(--ink-primary)]">
          Hồ sơ cá nhân
        </h2>
        <button
          type="button"
          disabled={busy || savingName}
          onClick={handleClose}
          aria-label="Đóng hộp thoại hồ sơ cá nhân"
          className="flex min-h-10 min-w-10 items-center justify-center rounded-xl text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </header>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain p-5">
        <div className="flex flex-col items-center gap-4">
          <div className="relative inline-flex items-center justify-center rounded-full shadow-md">
            <UserAvatar
              name={profile.displayName || profile.email}
              avatarUrl={profile.avatarUrl}
              size="2xl"
            />
            {busy && (
              <span
                aria-hidden="true"
                className="absolute inset-0 flex items-center justify-center rounded-full bg-black/45"
              >
                <Loader2 className="h-8 w-8 animate-spin text-white" />
              </span>
            )}
          </div>

          {!profile.avatarUrl && (
            <p className="text-xs text-[var(--ink-muted)]">Chưa có ảnh đại diện</p>
          )}

          {avatarError && (
            <p
              role="alert"
              className="text-center text-xs font-medium text-[var(--status-danger)]"
            >
              {avatarError}
            </p>
          )}

          <input
            ref={inputRef}
            type="file"
            accept={IMAGE_ONLY_ACCEPT}
            tabIndex={-1}
            aria-hidden="true"
            className="hidden"
            onChange={(e) => handleFileChange(e.target.files?.[0])}
          />

          <div className="flex w-full flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => inputRef.current?.click()}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-4 text-sm font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-60"
            >
              {busyAction === "upload" ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Camera className="h-4 w-4 text-[var(--accent-brick)]" aria-hidden="true" />
              )}
              <span>{avatarActionLabel}</span>
            </button>

            {profile.hasCustomAvatar && (
              <button
                type="button"
                disabled={busy}
                onClick={handleRemove}
                title={
                  profile.hasDefaultAvatar
                    ? "Gỡ ảnh đã đổi để quay về ảnh gốc"
                    : "Gỡ ảnh đại diện để quay về mặc định"
                }
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-paper)] px-4 text-sm font-semibold text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)] disabled:opacity-60"
              >
                {busyAction === "remove" ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                )}
                <span>Gỡ ảnh</span>
              </button>
            )}
          </div>
        </div>

        <div className="border-t border-[var(--border-paper)] pt-4 space-y-2">
          {editingName ? (
            <form onSubmit={handleSaveName} className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <label htmlFor="profile-modal-name-input" className="sr-only">
                Tên hiển thị
              </label>
              <input
                id="profile-modal-name-input"
                type="text"
                autoFocus
                maxLength={50}
                value={nameDraft}
                disabled={savingName}
                onChange={(e) => setNameDraft(e.target.value)}
                placeholder="Tên hiển thị của bạn"
                className="min-h-10 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3 text-base text-[var(--ink-primary)] sm:flex-1 sm:text-sm"
              />
              <div className="grid grid-cols-2 gap-2 sm:flex sm:shrink-0 sm:items-center">
                <button
                  type="submit"
                  disabled={savingName || !nameDraft.trim()}
                  aria-label="Lưu tên hiển thị"
                  title="Lưu tên"
                  className="inline-flex min-h-10 items-center justify-center gap-1 rounded-xl bg-[var(--ink-primary)] px-3.5 text-xs font-semibold text-[var(--bg-paper)] hover:opacity-90 disabled:opacity-50"
                >
                  {savingName ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>Lưu</span>
                </button>
                <button
                  type="button"
                  disabled={savingName}
                  onClick={cancelEditName}
                  aria-label="Hủy sửa tên"
                  title="Hủy"
                  className="inline-flex min-h-10 items-center justify-center gap-1 rounded-xl border border-[var(--border-paper)] px-3.5 text-xs font-semibold text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Hủy</span>
                </button>
              </div>
            </form>
          ) : (
            <div className="flex min-w-0 items-center gap-1.5">
              <p className="min-w-0 truncate text-base font-bold text-[var(--ink-primary)]">
                {profile.displayName || "Chưa đặt tên"}
              </p>
              <button
                type="button"
                onClick={startEditName}
                aria-label="Đổi tên hiển thị"
                title="Đổi tên hiển thị"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--ink-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
              >
                <Pencil className="h-4 w-4" aria-hidden="true" />
              </button>
              {nameSaved && (
                <span
                  role="status"
                  className="shrink-0 text-xs font-semibold text-[var(--status-finalized)]"
                >
                  Đã lưu tên
                </span>
              )}
            </div>
          )}

          {nameError && (
            <p role="alert" className="text-xs font-medium text-[var(--status-danger)]">
              {nameError}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <span className="truncate text-xs text-[var(--ink-muted)]">{profile.email}</span>
            <span className="shrink-0 rounded-full border border-[var(--border-paper)] bg-[var(--bg-subtle)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--ink-secondary)]">
              {profile.authProvider === "google" ? "Tài khoản Google" : "Tài khoản Email"}
            </span>
          </div>
        </div>
      </div>
    </ModalFrame>
  );
}


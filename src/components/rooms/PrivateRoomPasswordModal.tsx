"use client";

import { ArrowLeft, Eye, EyeOff, KeyRound, Lock, LogIn, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AuthModal } from "@/components/auth/AuthModal";
import { ModalFrame } from "@/components/ui/ModalFrame";
import { RoomBadges } from "@/components/ui/RoomBadges";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { trackEvent } from "@/lib/analytics/client";
import { useBodyScrollLock } from "@/lib/client/use-body-scroll-lock";
import type { GroupAccessPreview, Profile } from "@/lib/domain/types";
import { ROOM_PASSWORD_MAX_LENGTH } from "@/lib/security/room-password";

interface PrivateRoomUnlockFormProps {
  groupId: string;
  hasPassword: boolean;
  onUnlocked: () => void;
  onCancel?: () => void;
  submitLabel?: string;
  autoFocus?: boolean;
}

export function PrivateRoomUnlockForm({
  groupId,
  hasPassword,
  onUnlocked,
  onCancel,
  submitLabel = "Mở khóa & vào phòng",
  autoFocus = false,
}: PrivateRoomUnlockFormProps) {
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!hasPassword) {
    return (
      <div className="space-y-3 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] p-4 text-sm text-[var(--ink-secondary)]">
        <p>
          Phòng riêng tư này chưa thiết lập mật khẩu. Bạn cần mở từ link mời do chủ phòng gửi để
          tham gia.
        </p>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="min-h-10 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
          >
            Đóng
          </button>
        )}
      </div>
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = password.trim();
    if (!trimmed) {
      setError("Vui lòng nhập mật khẩu phòng.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/groups/${groupId}/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: trimmed }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error?.message || "Mật khẩu phòng chưa đúng.");
        return;
      }
      trackEvent("room_joined", { via: "private_password" });
      setPassword("");
      onUnlocked();
    } catch {
      setError("Mất kết nối khi kiểm tra mật khẩu. Vui lòng thử lại.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3.5">
      <div>
        <label
          htmlFor={`unlock-room-pw-${groupId}`}
          className="block text-sm font-semibold text-[var(--ink-primary)]"
        >
          Mật khẩu phòng
        </label>
        <div className="relative mt-1.5">
          <input
            id={`unlock-room-pw-${groupId}`}
            type={showPassword ? "text" : "password"}
            required
            maxLength={ROOM_PASSWORD_MAX_LENGTH}
            autoFocus={autoFocus}
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              if (error) setError(null);
            }}
            placeholder="Nhập mật khẩu do chủ phòng đặt"
            className="min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] pr-12 pl-3.5 text-base sm:text-sm"
          />
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
            aria-pressed={showPassword}
            className="absolute right-0.5 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
          >
            {showPassword ? (
              <EyeOff className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Eye className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] px-3 py-2 text-xs text-[var(--status-danger)]"
        >
          {error}
        </div>
      )}

      <div className="flex gap-2">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="min-h-11 flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] text-sm font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
          >
            Hủy
          </button>
        )}
        <button
          type="submit"
          disabled={submitting}
          className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent-brick-solid)] px-4 text-sm font-semibold text-white hover:bg-[var(--accent-brick-solid-hover)] disabled:opacity-60"
        >
          <KeyRound className="h-4 w-4" aria-hidden="true" />
          <span>{submitting ? "Đang mở khóa..." : submitLabel}</span>
        </button>
      </div>
    </form>
  );
}

interface PrivateRoomPasswordModalProps {
  room: { groupId: string; name: string; hasPassword: boolean } | null;
  onClose: () => void;
  onUnlocked: (groupId: string) => void;
}

export function PrivateRoomPasswordModal({
  room,
  onClose,
  onUnlocked,
}: PrivateRoomPasswordModalProps) {
  useBodyScrollLock(Boolean(room));

  if (!room) return null;

  return (
    <ModalFrame titleId="unlock-private-room-title" onClose={onClose}>
      <header className="modal-header items-center border-b border-[var(--border-paper)] pb-3">
        <div className="min-w-0">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent-brick)]">
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Phòng riêng tư</span>
          </div>
          <h2 id="unlock-private-room-title" className="truncate text-lg font-bold text-[var(--ink-primary)]">
            {room.name}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng hộp thoại"
          className="flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-xl text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </header>
      <div className="modal-content pt-4">
        <PrivateRoomUnlockForm
          groupId={room.groupId}
          hasPassword={room.hasPassword}
          autoFocus
          onCancel={onClose}
          onUnlocked={() => onUnlocked(room.groupId)}
        />
      </div>
    </ModalFrame>
  );
}

interface PrivateRoomGateProps {
  preview: Extract<GroupAccessPreview, { status: "locked_private" }>;
  profile: Profile | null;
}

export function PrivateRoomGate({ preview, profile: initialProfile }: PrivateRoomGateProps) {
  const router = useRouter();
  const [profile, setProfile] = useState<Profile | null>(initialProfile);
  const [authOpen, setAuthOpen] = useState(false);

  return (
    <div className="min-h-dvh bg-[var(--bg-paper)] px-4 py-10 text-[var(--ink-primary)]">
      <div className="mx-auto max-w-md space-y-4">
        <Link
          href="/"
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl px-2 text-sm font-semibold text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Về sảnh phòng chờ</span>
        </Link>

        <article className="overflow-hidden rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)]">
          <div className="relative h-48 w-full bg-[var(--bg-subtle)]">
            <img
              src={preview.coverImageUrl || "/images/room-cover-fallback.jpg"}
              alt={`Ảnh bìa phòng ${preview.name}`}
              className="h-full w-full object-cover"
              onError={(e) => {
                if (e.currentTarget.dataset.fallbackApplied === "1") return;
                e.currentTarget.dataset.fallbackApplied = "1";
                e.currentTarget.src = "/images/room-cover-fallback.jpg";
              }}
            />
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 via-black/30 to-transparent p-3.5 text-white">
              <RoomBadges
                visibility="private"
                expiresAt={preview.expiresAt}
                variant="overlay"
                showRemaining
              />
            </div>
          </div>

          <div className="space-y-4 p-5">
            <div className="space-y-1.5">
              <h1 className="break-words text-xl font-bold text-[var(--ink-primary)]">{preview.name}</h1>
              {preview.description && (
                <p className="break-words text-sm text-[var(--ink-secondary)]">
                  {preview.description}
                </p>
              )}
              <div className="flex min-w-0 items-center gap-2 pt-1 text-xs text-[var(--ink-muted)]">
                <UserAvatar
                  name={preview.creatorName}
                  avatarUrl={preview.creatorAvatarUrl}
                  size="sm"
                />
                <span className="truncate">Tạo bởi {preview.creatorName}</span>
              </div>
            </div>

            {preview.isExpired ? (
              <div className="rounded-xl bg-[var(--bg-subtle)] px-4 py-3 text-center text-sm font-semibold text-[var(--ink-muted)]">
                Phòng này đã hết hạn 24 giờ nên không thể tham gia thêm.
              </div>
            ) : !profile ? (
              <div className="space-y-3 border-t border-[var(--border-paper)] pt-4">
                <p className="text-xs text-[var(--ink-secondary)]">
                  Đăng nhập nhanh trước khi nhập mật khẩu để vào phòng riêng tư này.
                </p>
                <button
                  type="button"
                  onClick={() => setAuthOpen(true)}
                  className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent-brick-solid)] px-4 text-sm font-semibold text-white hover:bg-[var(--accent-brick-solid-hover)]"
                >
                  <LogIn className="h-4 w-4" aria-hidden="true" />
                  <span>Đăng nhập để mở khóa phòng</span>
                </button>
              </div>
            ) : (
              <div className="border-t border-[var(--border-paper)] pt-4">
                <PrivateRoomUnlockForm
                  groupId={preview.groupId}
                  hasPassword={preview.hasPassword}
                  onUnlocked={() => {
                    router.refresh();
                  }}
                />
              </div>
            )}
          </div>
        </article>
      </div>

      <AuthModal
        open={authOpen}
        title="Đăng nhập để mở khóa phòng"
        onClose={() => setAuthOpen(false)}
        onSuccess={(loggedIn) => {
          setProfile(loggedIn);
          setAuthOpen(false);
        }}
      />
    </div>
  );
}


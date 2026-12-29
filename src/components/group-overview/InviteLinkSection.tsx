"use client";

import { Ban, Check, Copy, Link2, Loader2, QrCode, RefreshCw, Share2 } from "lucide-react";
import dynamic from "next/dynamic";
import { useState } from "react";

const QrCodeModal = dynamic(
  () => import("@/components/ui/QrCodeModal").then((m) => m.QrCodeModal),
  { ssr: false },
);

interface InviteLinkSectionProps {
  inviteUrl: string | null;
  roomName?: string;
  isOwner: boolean;
  copied: boolean;
  canNativeShare: boolean;
  busy: string | null;
  onCopyInvite: () => void;
  onNativeShare: () => void;
  onRotateInvite: () => void;
  onRevokeInvite: () => void;
}

export function InviteLinkSection({
  inviteUrl,
  roomName,
  isOwner,
  copied,
  canNativeShare,
  busy,
  onCopyInvite,
  onNativeShare,
  onRotateInvite,
  onRevokeInvite,
}: InviteLinkSectionProps) {
  const [qrOpen, setQrOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState<"rotate" | "revoke" | null>(null);

  const isRotating = busy === "rotate_invite";
  const isRevoking = busy === "revoke_invite";

  return (
    <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5 space-y-3">
      <div className="flex items-center gap-2">
        <Link2 className="h-5 w-5 text-[var(--accent-brick)]" aria-hidden="true" />
        <h2 className="text-lg font-bold">Mời bạn bè qua Zalo / Link</h2>
      </div>

      {inviteUrl ? (
        <div className="space-y-3">
          <div className="rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] px-3.5 py-2.5 text-xs font-medium break-all text-[var(--ink-secondary)]">
            {inviteUrl}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onCopyInvite}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--accent-brick-solid)] px-4 text-sm font-semibold text-white hover:bg-[var(--accent-brick-solid-hover)]"
            >
              {copied ? (
                <>
                  <Check className="h-4 w-4" aria-hidden="true" />
                  <span>Đã sao chép link mời</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" aria-hidden="true" />
                  <span>Sao chép link mời</span>
                </>
              )}
            </button>

            {canNativeShare && (
              <button
                type="button"
                onClick={onNativeShare}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--ink-primary)] px-4 text-sm font-semibold text-[var(--bg-paper)] hover:opacity-90"
              >
                <Share2 className="h-4 w-4" aria-hidden="true" />
                <span>Chia sẻ ngay</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setQrOpen(true)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3.5 text-sm font-semibold hover:bg-[var(--bg-subtle)]"
            >
              <QrCode className="h-4 w-4" aria-hidden="true" />
              <span>Mã QR</span>
            </button>
          </div>

          {isOwner && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-paper)] pt-3">
              <span className="text-xs text-[var(--ink-muted)]">Quản lý link mời</span>
              {confirmAction ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-medium text-[var(--ink-secondary)]">
                    {confirmAction === "rotate"
                      ? "Link cũ sẽ hết hiệu lực?"
                      : "Thu hồi link hiện tại?"}
                  </span>
                  <button
                    type="button"
                    disabled={isRotating || isRevoking}
                    onClick={() => {
                      const action = confirmAction;
                      setConfirmAction(null);
                      if (action === "rotate") onRotateInvite();
                      else onRevokeInvite();
                    }}
                    className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-white disabled:opacity-60 ${
                      confirmAction === "revoke"
                        ? "bg-[var(--status-danger-solid)] hover:bg-[var(--status-danger-solid-hover)]"
                        : "bg-[var(--accent-brick-solid)] hover:bg-[var(--accent-brick-solid-hover)]"
                    }`}
                  >
                    {(isRotating || isRevoking) && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    )}
                    <span>{confirmAction === "rotate" ? "Xác nhận đổi" : "Xác nhận thu hồi"}</span>
                  </button>
                  <button
                    type="button"
                    disabled={isRotating || isRevoking}
                    onClick={() => setConfirmAction(null)}
                    className="inline-flex min-h-10 items-center rounded-xl border border-[var(--border-strong)] px-3 text-xs font-semibold text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                  >
                    Hủy
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isRotating || isRevoking}
                    onClick={() => setConfirmAction("rotate")}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3 text-xs font-semibold hover:bg-[var(--bg-subtle)] disabled:opacity-60"
                  >
                    {isRotating ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>{isRotating ? "Đang tạo..." : "Tạo link mới"}</span>
                  </button>
                  <button
                    type="button"
                    disabled={isRotating || isRevoking}
                    onClick={() => setConfirmAction("revoke")}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] px-3 text-xs font-semibold text-[var(--status-danger)] hover:bg-[var(--status-danger)]/15 disabled:opacity-60"
                  >
                    {isRevoking ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>{isRevoking ? "Đang thu hồi..." : "Thu hồi link"}</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-[var(--ink-secondary)]">
            {isOwner
              ? "Phòng hiện chưa có link mời đang hoạt động (hoặc đã thu hồi)."
              : "Hãy hỏi chủ phòng để lấy link mời mới khi cần mời thêm người."}
          </p>
          {isOwner && (
            <button
              type="button"
              disabled={isRotating}
              onClick={onRotateInvite}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--accent-brick-solid)] px-4 text-sm font-semibold text-white hover:bg-[var(--accent-brick-solid-hover)] disabled:opacity-60"
            >
              {isRotating ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{isRotating ? "Đang tạo link..." : "Tạo link mời mới"}</span>
            </button>
          )}
        </div>
      )}

      {inviteUrl && (
        <QrCodeModal
          open={qrOpen}
          onClose={() => setQrOpen(false)}
          url={inviteUrl}
          roomName={roomName}
        />
      )}
    </section>
  );
}

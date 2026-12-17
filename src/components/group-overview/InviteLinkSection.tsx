"use client";

import { Ban, Check, Copy, Link2, QrCode, RefreshCw, Share2 } from "lucide-react";
import { useState } from "react";
import { QrCodeModal } from "@/components/ui/QrCodeModal";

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
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--accent-brick)] px-4 text-sm font-semibold text-white hover:bg-[var(--accent-brick-hover)]"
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

            {isOwner && (
              <>
                <button
                  type="button"
                  disabled={busy === "rotate_invite"}
                  onClick={onRotateInvite}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3.5 text-sm font-semibold hover:bg-[var(--bg-subtle)]"
                >
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  <span>Tạo link mới</span>
                </button>
                <button
                  type="button"
                  disabled={busy === "revoke_invite"}
                  onClick={onRevokeInvite}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] px-3.5 text-sm font-semibold text-[var(--status-danger)]"
                >
                  <Ban className="h-4 w-4" aria-hidden="true" />
                  <span>Thu hồi link</span>
                </button>
              </>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-[var(--ink-secondary)]">
            {isOwner
              ? "Phòng hiện chưa có link mời đang hoạt động (hoặc đã thu hồi)."
              : "Hãy hỏi chủ phòng để lấy link mời mới khi cần rủ thêm người."}
          </p>
          {isOwner && (
            <button
              type="button"
              disabled={busy === "rotate_invite"}
              onClick={onRotateInvite}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--accent-brick)] px-4 text-sm font-semibold text-white hover:bg-[var(--accent-brick-hover)]"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>Tạo link mời mới</span>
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


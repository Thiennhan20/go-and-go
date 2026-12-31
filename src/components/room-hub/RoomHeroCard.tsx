"use client";

import { Camera, Check, Loader2, QrCode, Share2, Users } from "lucide-react";
import { RoomBadges } from "@/components/ui/RoomBadges";
import type { RoomHubPayload } from "@/lib/domain/types";

interface RoomHeroCardProps {
  data: RoomHubPayload;
  totalPhotoCount?: number;
  onlineCount?: number;
  inviteCopied?: boolean;
  inviteBusy?: boolean;
  onShareInvite?: () => void;
  onOpenQr?: () => void;
}

export function RoomHeroCard({
  data,
  totalPhotoCount,
  onlineCount = 0,
  inviteCopied = false,
  inviteBusy = false,
  onShareInvite,
  onOpenQr,
}: RoomHeroCardProps) {
  const displayPhotoCount = totalPhotoCount ?? data.totalPhotoCount ?? data.photos.length;
  const canShareInvite = data.isOwner && Boolean(onShareInvite);

  return (
    <section className="overflow-hidden rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)]">
      <div className="relative h-56 w-full bg-[var(--bg-subtle)] sm:h-72">
        <img
          src={data.group.coverImageUrl || "/images/room-cover-fallback.jpg"}
          alt={`Ảnh bìa phòng ${data.group.name}`}
          decoding="async"
          onError={(e) => {
            if (e.currentTarget.dataset.fallbackApplied === "1") return;
            e.currentTarget.dataset.fallbackApplied = "1";
            e.currentTarget.src = "/images/room-cover-fallback.jpg";
          }}
          className="h-full w-full object-cover"
        />
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 via-black/30 to-transparent p-4 text-white">
          <RoomBadges
            visibility={data.group.visibility}
            expiresAt={data.group.expiresAt}
            expiredLabel="Đã đóng sảnh"
            variant="overlay"
            showRemaining
          />
        </div>
      </div>

      <div className="p-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h1 className="break-words text-2xl font-bold tracking-[-0.02em] text-[var(--ink-primary)]">
              {data.group.name}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[var(--ink-muted)] tabular-nums">
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-paper)] px-3 py-1.5">
              <Users className="h-3.5 w-3.5 text-[var(--accent-brick)]" aria-hidden="true" />
              {data.memberCount} thành viên
            </span>
            {data.isMember && onlineCount > 0 && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--status-finalized-soft)] px-3 py-1.5 text-[var(--status-finalized)]">
                <span className="relative flex h-2 w-2" aria-hidden="true">
                  <span className="motion-safe:animate-ping absolute inline-flex h-full w-full rounded-full bg-current opacity-60" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-current" />
                </span>
                {onlineCount} đang xem
              </span>
            )}
            {data.isMember && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-paper)] px-3 py-1.5">
                <Camera className="h-3.5 w-3.5 text-[var(--status-finalized)]" aria-hidden="true" />
                {displayPhotoCount} khoảnh khắc
              </span>
            )}
            {canShareInvite && (
              <>
                <button
                  type="button"
                  disabled={inviteBusy}
                  onClick={onShareInvite}
                  aria-label={inviteCopied ? "Đã sao chép link mời" : "Mời bạn bè vào phòng"}
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-[var(--border-paper)] bg-[var(--bg-surface)] px-3 py-1 text-xs font-semibold text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-paper)] disabled:opacity-60"
                >
                  {inviteBusy ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent-brick)]" aria-hidden="true" />
                      <span>Đang tạo...</span>
                    </>
                  ) : inviteCopied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[var(--status-finalized)]" aria-hidden="true" />
                      <span>Đã sao chép</span>
                    </>
                  ) : (
                    <>
                      <Share2 className="h-3.5 w-3.5 text-[var(--accent-brick)]" aria-hidden="true" />
                      <span>Mời bạn bè</span>
                    </>
                  )}
                </button>
                {onOpenQr && (
                  <button
                    type="button"
                    disabled={inviteBusy}
                    onClick={onOpenQr}
                    aria-label="Hiện mã QR mời vào phòng"
                    className="inline-flex min-h-8 items-center gap-1 rounded-full border border-[var(--border-paper)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-semibold text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-paper)] disabled:opacity-60"
                  >
                    <QrCode className="h-3.5 w-3.5 text-[var(--ink-secondary)]" aria-hidden="true" />
                    <span className="hidden sm:inline">QR</span>
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

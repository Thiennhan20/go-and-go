"use client";

import { Camera, Check, Share2, Users } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { RoomBadges } from "@/components/ui/RoomBadges";
import type { TodayPollPayload } from "@/lib/domain/types";

interface RoomHeroCardProps {
  data: TodayPollPayload;
  totalPhotoCount?: number;
  onlineCount?: number;
}

export function RoomHeroCard({ data, totalPhotoCount, onlineCount = 0 }: RoomHeroCardProps) {
  const displayPhotoCount = totalPhotoCount ?? data.totalPhotoCount ?? data.photos.length;
  const [copied, setCopied] = useState(false);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const canShareRoom = data.group.visibility === "public" || data.isMember;

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    };
  }, []);

  async function handleQuickShare() {
    if (typeof window === "undefined") return;
    const shareUrl = `${window.location.origin}/groups/${data.group.id}/today`;
    const shareText =
      data.group.description || `Tham gia phòng "${data.group.name}" trên Đi Đâu Đây`;

    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: data.group.name,
          text: shareText,
          url: shareUrl,
        });
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
      }
    }

    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = setTimeout(() => setCopied(false), 2200);
    } catch {
      // Clipboard API unavailable
    }
  }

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
            {data.group.description && (
              <p className="break-words text-sm text-[var(--ink-secondary)]">
                {data.group.description}
              </p>
            )}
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
                {displayPhotoCount} ảnh
              </span>
            )}
            {canShareRoom && (
              <button
                type="button"
                onClick={() => void handleQuickShare()}
                aria-label={copied ? "Đã sao chép liên kết phòng" : "Chia sẻ phòng"}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-[var(--border-paper)] bg-[var(--bg-surface)] px-3 py-1 text-xs font-semibold text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-paper)]"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[var(--status-finalized)]" aria-hidden="true" />
                    <span>Đã sao chép</span>
                  </>
                ) : (
                  <>
                    <Share2 className="h-3.5 w-3.5 text-[var(--accent-brick)]" aria-hidden="true" />
                    <span>Chia sẻ</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}


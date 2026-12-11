"use client";

import { Camera, Check, CheckCircle2, ExternalLink, MapPin } from "lucide-react";
import { getCategoryLabel } from "@/lib/domain/places-categories";
import type { PollDetail, RankedNomination } from "@/lib/domain/types";

interface FinalizedPlaceCardProps {
  pollDetail: PollDetail;
  winningNomination: RankedNomination;
  nominations: RankedNomination[];
  isOwner: boolean;
  canPostPhotoNow: boolean;
  busyAction: string | null;
  onConfirmVisit: () => void;
  onOpenUpload: () => void;
}

export function FinalizedPlaceCard({
  pollDetail,
  winningNomination,
  nominations,
  isOwner,
  canPostPhotoNow,
  busyAction,
  onConfirmVisit,
  onOpenUpload,
}: FinalizedPlaceCardProps) {
  return (
    <section className="space-y-4">
      <div className="rounded-2xl border border-[var(--status-finalized)]/35 bg-[var(--status-finalized-soft)] p-5 text-[var(--ink-primary)]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--status-finalized)]">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              <span>
                Địa điểm đã chốt{" "}
                {pollDetail.poll.finalizedMode === "manual_no_votes"
                  ? "· Chốt thủ công (chưa có phiếu)"
                  : ""}
              </span>
            </div>
            <h2 className="text-2xl font-bold tracking-[-0.02em] text-[var(--ink-primary)]">
              {winningNomination.place.displayName}
            </h2>
            <div className="flex flex-wrap items-center gap-2 text-sm text-[var(--ink-secondary)]">
              <span className="rounded-full bg-[var(--bg-surface)] px-2.5 py-0.5 text-xs font-semibold text-[var(--ink-primary)]">
                {getCategoryLabel(winningNomination.place.category)}
              </span>
              {winningNomination.place.displayAddress && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{winningNomination.place.displayAddress}</span>
                </span>
              )}
            </div>
          </div>

          {pollDetail.visit ? (
            <div className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-[var(--status-finalized)] px-3.5 text-xs font-bold text-white">
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Đã ghé</span>
            </div>
          ) : isOwner ? (
            <button
              type="button"
              disabled={busyAction === "visited"}
              onClick={onConfirmVisit}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[var(--status-finalized)] bg-[var(--bg-surface)] px-4 text-sm font-semibold text-[var(--status-finalized)] hover:bg-[var(--bg-paper)] disabled:opacity-60"
            >
              <Check className="h-4 w-4" aria-hidden="true" />
              <span>{busyAction === "visited" ? "Đang ghi..." : "Xác nhận đã ghé"}</span>
            </button>
          ) : null}
        </div>

        {winningNomination.place.attributions &&
          winningNomination.place.attributions.length > 0 && (
            <div className="mt-2 text-xs text-[var(--ink-secondary)]">
              Nguồn: {winningNomination.place.attributions.map((a) => a.provider).join(", ")} · Dữ
              liệu Google Places
            </div>
          )}

        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          <a
            href={winningNomination.place.googleMapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--status-finalized)] px-4 text-sm font-semibold text-white hover:opacity-95"
          >
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
            <span>Mở Google Maps</span>
          </a>

          {canPostPhotoNow && (
            <button
              type="button"
              onClick={onOpenUpload}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--accent-brick)] px-4 text-sm font-semibold text-white hover:bg-[var(--accent-brick-hover)]"
            >
              <Camera className="h-4 w-4" aria-hidden="true" />
              <span>Thêm ảnh check-in</span>
            </button>
          )}
        </div>
      </div>

      {/* Kết quả bình chọn (chỉ đọc) */}
      <details className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-4">
        <summary className="cursor-pointer text-sm font-bold text-[var(--ink-primary)]">
          Xem chi tiết phiếu bình chọn ({pollDetail.uniqueVoterCount}/{pollDetail.totalMemberCount}{" "}
          người đã chọn)
        </summary>
        <ul className="mt-3 space-y-2">
          {nominations.map((nom, idx) => (
            <li
              key={nom.id}
              className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] px-3.5 py-2.5 text-sm"
            >
              <div className="min-w-0">
                <div className="truncate font-semibold">
                  #{idx + 1} {nom.place.displayName}
                </div>
                <div className="text-xs text-[var(--ink-muted)]">
                  {nom.voterNames.length > 0
                    ? `Phiếu: ${nom.voterNames.join(", ")}`
                    : "Chưa có phiếu"}
                </div>
              </div>
              <span className="shrink-0 font-bold tabular-nums text-[var(--ink-primary)]">
                {nom.voteCount} phiếu
              </span>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}


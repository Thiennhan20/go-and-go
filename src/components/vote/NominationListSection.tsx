"use client";

import { Check, Compass, MapPin, Plus, Sparkles, Users } from "lucide-react";
import Link from "next/link";
import { SelectMenu } from "@/components/ui/SelectMenu";
import { getCategoryLabel } from "@/lib/domain/places-categories";
import { computeRankingLeader } from "@/lib/domain/ranking";
import { formatLastVisitedLabel } from "@/lib/domain/timezone";
import type { PollDetail } from "@/lib/domain/types";

interface NominationListSectionProps {
  groupId: string;
  pollDetail: PollDetail;
  displayDate: string;
  isOwner: boolean;
  busyAction: string | null;
  pendingVoteIds: Record<string, boolean>;
  manualWinnerId: string;
  onChangeManualWinnerId: (id: string) => void;
  confirmFinalizeOpen: boolean;
  onSetConfirmFinalizeOpen: (open: boolean) => void;
  onOpenManual: () => void;
  onToggleVote: (nominationId: string, currentlyVoted: boolean) => void;
  onFinalize: (manualNomId?: string) => void;
}

export function NominationListSection({
  groupId,
  pollDetail,
  displayDate,
  isOwner,
  busyAction,
  pendingVoteIds,
  manualWinnerId,
  onChangeManualWinnerId,
  confirmFinalizeOpen,
  onSetConfirmFinalizeOpen,
  onOpenManual,
  onToggleVote,
  onFinalize,
}: NominationListSectionProps) {
  const nominations = pollDetail.nominations;
  const { leader, hasVotes } = computeRankingLeader(nominations);
  const effectiveManualId = manualWinnerId || nominations[0]?.id || "";

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold tracking-[-0.01em]">
          Địa điểm đang đề xuất ({nominations.length})
        </h2>
        <div className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--ink-secondary)] tabular-nums">
          <Users className="h-4 w-4" aria-hidden="true" />
          <span>
            {pollDetail.uniqueVoterCount}/{pollDetail.totalMemberCount} người đã chọn
          </span>
        </div>
      </div>

      {nominations.length === 0 ? (
        <div className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-6 text-center space-y-3">
          <p className="text-sm text-[var(--ink-secondary)]">
            Chưa có địa điểm nào được đề xuất. Bạn có thể tìm quán quanh đây, thêm thủ công hoặc
            đăng ảnh check-in ngay kèm định vị!
          </p>
          {!pollDetail.isReadOnly && (
            <div className="flex flex-wrap justify-center gap-2">
              <Link
                href={`/groups/${groupId}/explore`}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[var(--accent-brick)] px-4 text-sm font-semibold text-white"
              >
                <Compass className="h-4 w-4" aria-hidden="true" />
                <span>Tìm quán quanh đây</span>
              </Link>
              <button
                type="button"
                onClick={onOpenManual}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-4 text-sm font-semibold"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Thêm thủ công</span>
              </button>
            </div>
          )}
        </div>
      ) : (
        <ul className="space-y-3">
          {nominations.map((nom, idx) => {
            const isPending = Boolean(pendingVoteIds[nom.id]);
            const isLeading = idx === 0 && nom.voteCount > 0;
            return (
              <li
                key={nom.id}
                data-testid={`nomination-card-${nom.id}`}
                className={`rounded-2xl border p-4 transition-colors ${
                  nom.votedByMe
                    ? "border-[var(--accent-brick)]/45 bg-[var(--bg-surface)]"
                    : "border-[var(--border-paper)] bg-[var(--bg-surface)]"
                }`}
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-[var(--bg-subtle)] px-1.5 text-xs font-bold tabular-nums text-[var(--ink-secondary)]">
                        #{idx + 1}
                      </span>
                      <h3 className="text-base font-bold text-[var(--ink-primary)]">
                        {nom.place.displayName}
                      </h3>
                      <span className="rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 text-xs font-semibold text-[var(--ink-secondary)]">
                        {getCategoryLabel(nom.place.category)}
                      </span>
                      {isLeading && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--status-finalized-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--status-finalized)]">
                          <Sparkles className="h-3 w-3" aria-hidden="true" />
                          <span>Đang dẫn đầu</span>
                        </span>
                      )}
                    </div>

                    {nom.place.displayAddress && (
                      <p className="flex items-start gap-1.5 text-sm text-[var(--ink-secondary)]">
                        <MapPin
                          className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ink-muted)]"
                          aria-hidden="true"
                        />
                        <span>{nom.place.displayAddress}</span>
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--ink-muted)]">
                      <span>{formatLastVisitedLabel(nom.lastVisitedDate, displayDate)}</span>
                      <span>· Đề xuất bởi {nom.nominatedByName}</span>
                      {nom.tieBreakReason && (
                        <span className="font-semibold text-[var(--status-warning)]">
                          · {nom.tieBreakReason}
                        </span>
                      )}
                    </div>

                    {nom.voterNames.length > 0 && (
                      <p className="text-xs text-[var(--ink-secondary)]">
                        Đã chọn: {nom.voterNames.join(", ")}
                      </p>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center justify-between gap-3 sm:flex-col sm:items-end">
                    <div className="text-right">
                      <span
                        data-testid={`vote-count-${nom.id}`}
                        className="text-xl font-bold tabular-nums text-[var(--ink-primary)]"
                      >
                        {nom.voteCount}
                      </span>{" "}
                      <span className="text-xs font-medium text-[var(--ink-secondary)]">phiếu</span>
                    </div>

                    {!pollDetail.isReadOnly && (
                      <button
                        type="button"
                        aria-pressed={nom.votedByMe}
                        disabled={isPending}
                        onClick={() => onToggleVote(nom.id, nom.votedByMe)}
                        className={`inline-flex min-h-11 min-w-[140px] items-center justify-center gap-1.5 rounded-xl px-4 text-sm font-semibold transition-colors ${
                          nom.votedByMe
                            ? "bg-[var(--accent-brick)] text-white hover:bg-[var(--accent-brick-hover)]"
                            : "border border-[var(--border-strong)] bg-[var(--bg-paper)] text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
                        } disabled:opacity-70`}
                      >
                        {nom.votedByMe && <Check className="h-4 w-4" aria-hidden="true" />}
                        <span>Mình ăn được</span>
                      </button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Khu vực chốt địa điểm của chủ phòng */}
      {!pollDetail.isReadOnly && isOwner && nominations.length > 0 && (
        <div className="rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-subtle)] p-5 space-y-3">
          {hasVotes && leader ? (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-base font-bold text-[var(--ink-primary)]">
                  Chốt địa điểm cho phòng
                </h3>
                <p className="text-sm text-[var(--ink-secondary)]">
                  Điểm dẫn đầu hiện tại:{" "}
                  <span className="font-bold text-[var(--ink-primary)]">
                    {leader.place.displayName}
                  </span>{" "}
                  ({leader.voteCount} phiếu)
                </p>
              </div>

              {!confirmFinalizeOpen ? (
                <button
                  type="button"
                  onClick={() => onSetConfirmFinalizeOpen(true)}
                  className="min-h-11 shrink-0 rounded-xl bg-[var(--status-finalized)] px-5 text-sm font-semibold text-white hover:opacity-95"
                >
                  Chốt quán dẫn đầu
                </button>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busyAction === "finalize"}
                    onClick={() => onFinalize()}
                    className="min-h-11 rounded-xl bg-[var(--status-finalized)] px-4 text-sm font-semibold text-white disabled:opacity-60"
                  >
                    {busyAction === "finalize" ? "Đang chốt..." : "Xác nhận chốt"}
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetConfirmFinalizeOpen(false)}
                    className="min-h-11 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-sm font-semibold"
                  >
                    Hủy
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <div className="inline-flex items-center gap-1.5 rounded-full bg-[var(--status-warning-soft)] px-2.5 py-0.5 text-xs font-bold text-[var(--status-warning)]">
                  Chưa có phiếu
                </div>
                <h3 className="mt-1.5 text-base font-bold text-[var(--ink-primary)]">
                  Chốt thủ công khi chưa có ai bỏ phiếu
                </h3>
                <p className="text-sm text-[var(--ink-secondary)]">
                  Chọn một điểm trong danh sách đề xuất để chốt cho cả phòng.
                </p>
              </div>
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                <SelectMenu
                  id="manual-winner-select"
                  ariaLabel="Chọn địa điểm chốt thủ công"
                  value={effectiveManualId}
                  onChange={onChangeManualWinnerId}
                  options={nominations.map((n) => ({
                    value: n.id,
                    label: n.place.displayName,
                  }))}
                  className="flex-1"
                />
                <button
                  type="button"
                  disabled={busyAction === "finalize" || !effectiveManualId}
                  onClick={() => onFinalize(effectiveManualId)}
                  className="min-h-11 shrink-0 rounded-xl bg-[var(--status-finalized)] px-5 text-sm font-semibold text-white disabled:opacity-60"
                >
                  {busyAction === "finalize" ? "Đang chốt..." : "Chốt thủ công"}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}


"use client";

import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  MapPin,
  Plus,
  Sparkles,
  Users,
  Vote,
} from "lucide-react";
import { useState } from "react";
import { SelectMenu } from "@/components/ui/SelectMenu";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { getCategoryLabel } from "@/lib/domain/places-categories";
import { computeRankingLeader } from "@/lib/domain/ranking";
import type { Group, PollDetail } from "@/lib/domain/types";

interface RoomPollSectionProps {
  group: Group;
  pollDetail: PollDetail | null;
  isOwner: boolean;
  isExpired: boolean;
  googleMapsUrl: string | null;
  busyAction: string | null;
  pendingVoteIds: Record<string, boolean>;
  onOpenNominate: () => void;
  onToggleVote: (nominationId: string, currentlyVoted: boolean) => void;
  onFinalize: (manualNomId?: string) => void;
}

export function RoomPollSection({
  group,
  pollDetail,
  isOwner,
  isExpired,
  googleMapsUrl,
  busyAction,
  pendingVoteIds,
  onOpenNominate,
  onToggleVote,
  onFinalize,
}: RoomPollSectionProps) {
  const [confirmFinalizeOpen, setConfirmFinalizeOpen] = useState(false);
  const [manualWinnerId, setManualWinnerId] = useState("");
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);

  const nominations = pollDetail?.nominations ?? [];
  const isFinalized =
    pollDetail?.poll.status === "finalized" && Boolean(pollDetail.winningNomination);
  const isOpenWithNominations =
    pollDetail?.poll.status === "open" && nominations.length > 0;

  async function handleCopySummary() {
    const winner = pollDetail?.winningNomination?.place;
    if (!winner) return;
    const roomUrl =
      typeof window !== "undefined"
        ? `${window.location.origin}/groups/${group.id}/today`
        : "";
    const lines = [
      `Chốt kèo "${group.name}": ${winner.displayName}`,
      winner.displayAddress ? `Địa chỉ: ${winner.displayAddress}` : null,
      winner.googleMapsUrl ? `Bản đồ: ${winner.googleMapsUrl}` : null,
      roomUrl ? `Xem phòng: ${roomUrl}` : null,
    ].filter(Boolean);
    const text = lines.join("\n");

    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        ta.style.left = "-9999px";
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        ok = document.execCommand("copy");
        document.body.removeChild(ta);
      } catch {
        ok = false;
      }
    }
    if (ok) {
      setCopyError(null);
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 2500);
    } else {
      setCopyError("Không thể sao chép tự động. Vui lòng thử lại.");
    }
  }

  // Case A: Đã chốt địa điểm thắng cuộc
  if (isFinalized && pollDetail?.winningNomination) {
    const win = pollDetail.winningNomination;
    return (
      <section id="room-poll" className="space-y-3">
        <div className="rounded-2xl border border-[var(--status-finalized)]/35 bg-[var(--status-finalized-soft)] p-5 text-[var(--ink-primary)] space-y-3">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--status-finalized)]">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              <span>
                Địa điểm đã chốt
                {pollDetail.poll.finalizedMode === "manual_no_votes"
                  ? " · Chủ phòng chọn trực tiếp"
                  : ""}
              </span>
            </div>

            <h2 className="text-xl font-bold tracking-[-0.02em] text-[var(--ink-primary)] sm:text-2xl">
              {win.place.displayName}
            </h2>

            <div className="flex flex-wrap items-center gap-2 text-sm text-[var(--ink-secondary)]">
              <span className="rounded-full bg-[var(--bg-surface)] px-2.5 py-0.5 text-xs font-semibold text-[var(--ink-primary)]">
                {getCategoryLabel(win.place.category)}
              </span>
              {win.place.displayAddress && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{win.place.displayAddress}</span>
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <a
              href={win.place.googleMapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[var(--status-finalized-solid)] px-4 text-xs font-semibold text-white hover:bg-[var(--status-finalized-solid-hover)]"
            >
              <span>Mở Google Maps</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>

            <button
              type="button"
              onClick={() => void handleCopySummary()}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--status-finalized)]/35 bg-[var(--bg-surface)] px-3.5 text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-paper)]"
            >
              {copiedSummary ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[var(--status-finalized)]" aria-hidden="true" />
                  <span>Đã sao chép</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Sao chép tóm tắt kèo</span>
                </>
              )}
            </button>
          </div>
          {copyError && (
            <p role="alert" className="text-xs text-[var(--status-danger)]">
              {copyError}
            </p>
          )}
        </div>

        {nominations.length > 0 && (
          <details className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] px-5 py-3">
            <summary className="min-h-10 flex cursor-pointer items-center text-sm font-semibold text-[var(--ink-primary)]">
              Xem kết quả bình chọn ({pollDetail.uniqueVoterCount}/{pollDetail.totalMemberCount}{" "}
              người đã chọn)
            </summary>
            <ul className="mt-3 space-y-2">
              {nominations.map((nom, idx) => (
                <li
                  key={nom.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] px-3.5 py-2.5 text-sm"
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-[var(--ink-primary)]">
                      #{idx + 1} {nom.place.displayName}
                    </div>
                    <div className="text-xs text-[var(--ink-muted)]">
                      {nom.voterNames.length > 0
                        ? `Đã chọn: ${nom.voterNames.join(", ")}`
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
        )}
      </section>
    );
  }

  // Case B: Đang mở bình chọn và đã có đề xuất
  if (isOpenWithNominations && pollDetail) {
    const { leader, hasVotes } = computeRankingLeader(nominations);
    const effectiveManualId = manualWinnerId || nominations[0]?.id || "";
    const canVoteOrNominate = !isExpired && !pollDetail.isReadOnly;

    return (
      <section id="room-poll" className="space-y-3">
        {group.meetingLabel && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] px-4 py-3 text-sm">
            <div className="flex min-w-0 items-center gap-2">
              <MapPin
                className="h-4 w-4 shrink-0 text-[var(--status-finalized)]"
                aria-hidden="true"
              />
              <span className="truncate font-medium text-[var(--ink-primary)]">
                Điểm hẹn ban đầu: {group.meetingLabel}
              </span>
            </div>
            {googleMapsUrl && (
              <a
                href={googleMapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[var(--status-finalized)] hover:underline"
              >
                <span>Mở Google Maps</span>
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            )}
          </div>
        )}

        <div className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold tracking-[-0.01em] text-[var(--ink-primary)]">
                Bình chọn địa điểm ({nominations.length})
              </h2>
              <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ink-secondary)] tabular-nums">
                <Users className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {pollDetail.uniqueVoterCount}/{pollDetail.totalMemberCount} người đã chọn
                </span>
              </p>
            </div>

            {canVoteOrNominate && (
              <button
                type="button"
                onClick={onOpenNominate}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3.5 text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
              >
                <Plus className="h-3.5 w-3.5 text-[var(--accent-brick)]" aria-hidden="true" />
                <span>Đề xuất</span>
              </button>
            )}
          </div>

          <ul className="space-y-2.5">
            {nominations.map((nom, idx) => {
              const isPending = Boolean(pendingVoteIds[nom.id]);
              const isLeading = idx === 0 && nom.voteCount > 0;
              return (
                <li
                  key={nom.id}
                  data-testid={`nomination-card-${nom.id}`}
                  className={`rounded-xl border p-4 transition-colors ${
                    nom.votedByMe
                      ? "border-[var(--accent-brick)]/45 bg-[var(--bg-paper)]"
                      : "border-[var(--border-paper)] bg-[var(--bg-paper)]"
                  }`}
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-[var(--bg-subtle)] px-1.5 text-xs font-bold tabular-nums text-[var(--ink-secondary)]">
                          #{idx + 1}
                        </span>
                        <h3 className="break-words text-base font-bold text-[var(--ink-primary)]">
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
                        <p className="flex items-start gap-1.5 text-xs text-[var(--ink-secondary)]">
                          <MapPin
                            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]"
                            aria-hidden="true"
                          />
                          <span>{nom.place.displayAddress}</span>
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--ink-muted)]">
                        <span>Đề xuất bởi {nom.nominatedByName}</span>
                        {nom.tieBreakReason && (
                          <span className="font-semibold text-[var(--status-warning)]">
                            · {nom.tieBreakReason}
                          </span>
                        )}
                      </div>

                      {nom.voters && nom.voters.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-2 pt-0.5">
                          <div className="flex -space-x-2 overflow-hidden">
                            {nom.voters.slice(0, 5).map((voter) => (
                              <span
                                key={voter.userId}
                                title={voter.name}
                                className="inline-flex rounded-full ring-2 ring-[var(--bg-paper)]"
                              >
                                <UserAvatar
                                  name={voter.name}
                                  avatarUrl={voter.avatarUrl}
                                  size="sm"
                                />
                              </span>
                            ))}
                            {nom.voters.length > 5 && (
                              <span className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border-paper)] bg-[var(--bg-subtle)] text-[10px] font-bold text-[var(--ink-secondary)] ring-2 ring-[var(--bg-paper)]">
                                +{nom.voters.length - 5}
                              </span>
                            )}
                          </div>
                          <span className="min-w-0 flex-1 truncate text-xs text-[var(--ink-secondary)]">
                            {nom.voterNames.join(", ")}
                          </span>
                        </div>
                      ) : (
                        nom.voterNames.length > 0 && (
                          <p className="text-xs text-[var(--ink-secondary)]">
                            Đã chọn: {nom.voterNames.join(", ")}
                          </p>
                        )
                      )}
                    </div>

                    <div className="flex shrink-0 items-center justify-between gap-3 sm:flex-col sm:items-end">
                      <div className="text-right">
                        <span
                          data-testid={`vote-count-${nom.id}`}
                          className="text-lg font-bold tabular-nums text-[var(--ink-primary)]"
                        >
                          {nom.voteCount}
                        </span>{" "}
                        <span className="text-xs font-medium text-[var(--ink-secondary)]">
                          phiếu
                        </span>
                      </div>

                      {canVoteOrNominate && (
                        <button
                          type="button"
                          aria-pressed={nom.votedByMe}
                          disabled={isPending}
                          onClick={() => onToggleVote(nom.id, nom.votedByMe)}
                          className={`inline-flex min-h-10 min-w-[132px] items-center justify-center gap-1.5 rounded-xl px-4 text-sm font-semibold transition-colors ${
                            nom.votedByMe
                              ? "bg-[var(--accent-brick-solid)] text-white hover:bg-[var(--accent-brick-solid-hover)]"
                              : "border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
                          } disabled:opacity-70`}
                        >
                          {isPending ? (
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                          ) : (
                            nom.votedByMe && <Check className="h-4 w-4" aria-hidden="true" />
                          )}
                          <span>{nom.votedByMe ? "Đã chọn" : "Chọn chỗ này"}</span>
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>

          {isOwner && canVoteOrNominate && (
            <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-subtle)] p-4 space-y-3">
              {hasVotes && leader ? (
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-0.5">
                    <h3 className="text-sm font-bold text-[var(--ink-primary)]">
                      Chốt địa điểm cho phòng
                    </h3>
                    <p className="text-xs text-[var(--ink-secondary)]">
                      Dẫn đầu: <strong className="text-[var(--ink-primary)]">{leader.place.displayName}</strong>{" "}
                      ({leader.voteCount} phiếu) · Sau khi chốt sẽ cập nhật thành địa điểm chính của phòng.
                    </p>
                  </div>

                  {!confirmFinalizeOpen ? (
                    <button
                      type="button"
                      onClick={() => setConfirmFinalizeOpen(true)}
                      className="min-h-10 shrink-0 rounded-xl bg-[var(--status-finalized-solid)] px-4 text-xs font-semibold text-white hover:bg-[var(--status-finalized-solid-hover)]"
                    >
                      Chốt địa điểm dẫn đầu
                    </button>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={busyAction === "finalize"}
                        onClick={() => {
                          setConfirmFinalizeOpen(false);
                          onFinalize();
                        }}
                        className="min-h-10 rounded-xl bg-[var(--status-finalized-solid)] px-4 text-xs font-semibold text-white hover:bg-[var(--status-finalized-solid-hover)] disabled:opacity-60"
                      >
                        {busyAction === "finalize" ? "Đang chốt..." : "Xác nhận chốt"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmFinalizeOpen(false)}
                        className="min-h-10 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold"
                      >
                        Hủy
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div>
                    <h3 className="text-sm font-bold text-[var(--ink-primary)]">
                      Chốt trực tiếp (chưa có ai bỏ phiếu)
                    </h3>
                    <p className="text-xs text-[var(--ink-secondary)]">
                      Chọn một địa điểm trong danh sách để chốt thành điểm hẹn chính của phòng.
                    </p>
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <SelectMenu
                      id="manual-winner-select"
                      ariaLabel="Chọn địa điểm chốt thủ công"
                      value={effectiveManualId}
                      onChange={setManualWinnerId}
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
                      className="min-h-10 shrink-0 rounded-xl bg-[var(--status-finalized-solid)] px-4 text-xs font-semibold text-white hover:bg-[var(--status-finalized-solid-hover)] disabled:opacity-60"
                    >
                      {busyAction === "finalize" ? "Đang chốt..." : "Chốt thủ công"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    );
  }

  // Case C: Mặc định (chưa có đề xuất nào hoặc đã hết hạn)
  return (
    <section
      id="room-poll"
      className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5 space-y-3"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--status-finalized)]">
            <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Địa điểm buổi hẹn</span>
          </div>
          <p className="break-words text-base font-bold text-[var(--ink-primary)]">
            {group.meetingLabel || "Chủ phòng chưa đặt tên địa điểm cụ thể"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {googleMapsUrl && (
            <a
              href={googleMapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--status-finalized-solid)] px-4 text-xs font-semibold text-white hover:bg-[var(--status-finalized-solid-hover)]"
            >
              <span>Mở Google Maps</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          )}
          {!isExpired && pollDetail && pollDetail.poll.status === "open" && (
            <button
              type="button"
              onClick={onOpenNominate}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3.5 text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
            >
              <Vote className="h-3.5 w-3.5 text-[var(--accent-brick)]" aria-hidden="true" />
              <span>Bình chọn chỗ khác</span>
            </button>
          )}
        </div>
      </div>
    </section>
  );
}


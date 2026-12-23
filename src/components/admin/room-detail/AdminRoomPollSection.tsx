"use client";

import { RefreshCw, Trash2 } from "lucide-react";
import type { AdminRoomDetailDto } from "@/lib/data/admin";
import type { PollStatus } from "@/lib/domain/types";
import type { PendingRoomConfirmAction } from "./AdminRoomMembersSection";

const POLL_STATUS_LABELS: Record<PollStatus, string> = {
  open: "Đang mở",
  finalized: "Đã chốt",
  expired: "Hết hạn",
};

interface AdminRoomPollSectionProps {
  latestPoll: NonNullable<AdminRoomDetailDto["latestPoll"]>;
  busy: string | null;
  onConfirmAction: (action: PendingRoomConfirmAction) => void;
  onRunAction: (
    actionKey: string,
    payload: Record<string, unknown>,
    successMsg: string,
  ) => Promise<void>;
}

export function AdminRoomPollSection({
  latestPoll,
  busy,
  onConfirmAction,
  onRunAction,
}: AdminRoomPollSectionProps) {
  return (
    <section className="space-y-3 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold">
          Bình chọn hiện tại ({latestPoll.pollDate}) ·{" "}
          <span className="text-[var(--accent-brick)]">
            {POLL_STATUS_LABELS[latestPoll.status]}
          </span>
        </h2>
        <div className="flex flex-wrap gap-1.5">
          {(["open", "finalized", "expired"] as PollStatus[]).map((st) => (
            <button
              key={st}
              type="button"
              disabled={busy !== null || latestPoll.status === st}
              onClick={() =>
                void onRunAction(
                  `poll-${st}`,
                  { action: "update_poll_status", pollId: latestPoll.id, status: st },
                  `Đã đổi trạng thái bình chọn sang "${POLL_STATUS_LABELS[st]}".`,
                )
              }
              className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-paper)] px-2.5 text-[11px] font-semibold disabled:opacity-45"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              <span>{st === "open" ? "Mở lại" : st === "finalized" ? "Chốt" : "Hết hạn"}</span>
            </button>
          ))}
        </div>
      </div>

      {latestPoll.nominations.length === 0 ? (
        <p className="text-xs text-[var(--ink-muted)]">Chưa có địa điểm đề xuất nào.</p>
      ) : (
        <ul className="space-y-2">
          {latestPoll.nominations.map((n) => (
            <li
              key={n.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] px-3.5 py-2.5 text-sm"
            >
              <div className="min-w-0">
                <p className="font-semibold">{n.placeName}</p>
                <p className="text-xs text-[var(--ink-muted)]">
                  {n.voteCount} phiếu · bởi {n.nominatedByName}
                </p>
              </div>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() =>
                  onConfirmAction({
                    title: "Xóa đề xuất địa điểm?",
                    description: `Đề xuất "${n.placeName}" cùng toàn bộ ${n.voteCount} phiếu bình chọn sẽ bị xóa.`,
                    confirmLabel: "Xóa đề xuất",
                    run: () =>
                      onRunAction(
                        `nom-${n.id}`,
                        { action: "delete_nomination", nominationId: n.id },
                        `Đã xóa đề xuất "${n.placeName}".`,
                      ),
                  })
                }
                className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-[var(--status-danger-soft)] px-2.5 text-xs font-semibold text-[var(--status-danger)]"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Xóa</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}


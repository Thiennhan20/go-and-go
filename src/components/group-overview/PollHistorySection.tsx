"use client";

import { Camera, Check, CheckCircle2, History, Lock } from "lucide-react";
import Link from "next/link";
import { formatVietnamDateLabel } from "@/lib/domain/timezone";
import type { PollHistoryItem } from "@/lib/domain/types";

interface PollHistorySectionProps {
  groupId: string;
  history: PollHistoryItem[];
}

export function PollHistorySection({ groupId, history }: PollHistorySectionProps) {
  return (
    <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5 space-y-3">
      <div className="flex items-center gap-2">
        <History className="h-5 w-5 text-[var(--status-finalized)]" aria-hidden="true" />
        <h2 className="text-lg font-bold">Lịch sử hoạt động ({history.length})</h2>
      </div>

      {history.length === 0 ? (
        <p className="text-sm text-[var(--ink-secondary)]">Phòng chưa có phiên hoạt động nào.</p>
      ) : (
        <ul className="space-y-2.5">
          {history.map((item) => (
            <li
              key={item.poll.id}
              className="flex flex-col gap-2 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] p-3.5 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-[var(--ink-secondary)] tabular-nums">
                    {formatVietnamDateLabel(item.poll.pollDate)}
                  </span>
                  {item.visit ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--status-finalized)] px-2.5 py-0.5 text-xs font-bold text-white">
                      <Check className="h-3 w-3" aria-hidden="true" />
                      <span>Đã ghé</span>
                    </span>
                  ) : item.poll.status === "finalized" ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--status-finalized-soft)] px-2.5 py-0.5 text-xs font-bold text-[var(--status-finalized)]">
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      <span>Đã chốt</span>
                    </span>
                  ) : item.poll.status === "expired" ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 text-xs font-semibold text-[var(--ink-secondary)]">
                      <Lock className="h-3 w-3" aria-hidden="true" />
                      <span>Hết hạn · Chỉ đọc</span>
                    </span>
                  ) : (
                    <span className="rounded-full bg-[var(--accent-brick-soft)] px-2.5 py-0.5 text-xs font-bold text-[var(--accent-brick)]">
                      Đang mở
                    </span>
                  )}
                </div>

                <div className="font-bold text-[var(--ink-primary)]">
                  {item.winningPlace
                    ? item.winningPlace.displayName
                    : item.nominations.length > 0
                      ? `${item.nominations.length} địa điểm được đề xuất (chưa chốt)`
                      : "Chưa có đề xuất địa điểm"}
                </div>

                <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--ink-muted)] tabular-nums">
                  <span>{item.totalVotes} lượt chọn</span>
                  <span className="inline-flex items-center gap-1">
                    <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                    {item.photoCount} ảnh
                  </span>
                </div>
              </div>

              <Link
                href={`/groups/${groupId}/today?pollId=${item.poll.id}`}
                className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
              >
                Xem phiên này
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}


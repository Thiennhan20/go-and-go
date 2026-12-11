"use client";

import {
  CalendarClock,
  Camera,
  CheckCircle2,
  Clock,
  Compass,
  Globe,
  Lock,
  Plus,
  Utensils,
} from "lucide-react";
import Link from "next/link";
import { formatRemaining24h, getSessionLabel } from "@/lib/domain/session-types";
import type { PollDetail, PollStatus, TodayPollPayload } from "@/lib/domain/types";

interface PollHeaderCardProps {
  groupId: string;
  data: TodayPollPayload;
  status: PollStatus | "none";
  dateLabel: string;
  historicalPoll: PollDetail | null;
  activePollDetail: PollDetail | null;
  canPostPhotoNow: boolean;
  onOpenManual: () => void;
  onOpenUpload: () => void;
}

export function PollHeaderCard({
  groupId,
  data,
  status,
  dateLabel,
  historicalPoll,
  activePollDetail,
  canPostPhotoNow,
  onOpenManual,
  onOpenUpload,
}: PollHeaderCardProps) {
  const remaining = formatRemaining24h(data.group.expiresAt);

  return (
    <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                data.group.visibility === "private"
                  ? "bg-[var(--ink-primary)] text-[var(--bg-paper)]"
                  : "bg-[var(--status-finalized-soft)] text-[var(--status-finalized)]"
              }`}
            >
              {data.group.visibility === "private" ? (
                <Lock className="h-3 w-3" aria-hidden="true" />
              ) : (
                <Globe className="h-3 w-3" aria-hidden="true" />
              )}
              <span>{data.group.visibility === "private" ? "Riêng tư" : "Công khai"}</span>
            </span>
            <span className="rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 text-xs font-semibold text-[var(--ink-secondary)]">
              {getSessionLabel(data.group.sessionType)}
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums ${
                remaining.expired
                  ? "bg-[var(--bg-subtle)] text-[var(--ink-muted)]"
                  : "bg-[var(--accent-brick-soft)] text-[var(--accent-brick)]"
              }`}
            >
              <Clock className="h-3 w-3" aria-hidden="true" />
              <span>{remaining.label}</span>
            </span>
          </div>

          <h1 className="text-2xl font-bold tracking-[-0.02em] text-[var(--ink-primary)]">
            {historicalPoll ? `${data.group.name} · ${dateLabel}` : data.group.name}
          </h1>

          {data.group.description && (
            <p className="text-sm text-[var(--ink-secondary)]">{data.group.description}</p>
          )}

          <p className="text-sm text-[var(--ink-secondary)]">
            {data.memberCount} thành viên
            {data.group.meetingLabel ? ` · Điểm hẹn: ${data.group.meetingLabel}` : ""}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {status === "open" && (
            <span className="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-[var(--accent-brick-soft)] px-3 text-xs font-bold text-[var(--accent-brick)]">
              <Utensils className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Đang mở</span>
            </span>
          )}
          {status === "finalized" && (
            <span className="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-[var(--status-finalized-soft)] px-3 text-xs font-bold text-[var(--status-finalized)]">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Đã chốt điểm hẹn</span>
            </span>
          )}
          {status === "expired" && (
            <span className="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-[var(--bg-subtle)] px-3 text-xs font-bold text-[var(--ink-secondary)]">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Hết hạn · Chỉ đọc</span>
            </span>
          )}
          {status === "none" && (
            <span className="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-[var(--bg-subtle)] px-3 text-xs font-semibold text-[var(--ink-secondary)]">
              <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Chưa mở hoạt động</span>
            </span>
          )}
        </div>
      </div>

      {historicalPoll && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-sm">
          <span className="text-[var(--ink-secondary)]">
            Bạn đang xem lại phiên cũ ở chế độ chỉ đọc.
          </span>
          <Link
            href={`/groups/${groupId}/vote`}
            className="font-semibold text-[var(--accent-brick)] hover:underline"
          >
            Về hoạt động hiện tại
          </Link>
        </div>
      )}

      {/* Thanh thao tác chính trong phòng còn hạn 24h */}
      {!historicalPoll && !data.isExpired && activePollDetail && (
        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          {status === "open" && (
            <>
              <Link
                href={`/groups/${groupId}/explore`}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--accent-brick)] px-4 text-sm font-semibold text-white hover:bg-[var(--accent-brick-hover)]"
              >
                <Compass className="h-4 w-4" aria-hidden="true" />
                <span>Tìm quán</span>
              </Link>
              <button
                type="button"
                onClick={onOpenManual}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-4 text-sm font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Thêm quán thủ công</span>
              </button>
            </>
          )}

          {canPostPhotoNow && (
            <button
              type="button"
              onClick={onOpenUpload}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[var(--status-finalized)]/40 bg-[var(--status-finalized-soft)] px-4 text-sm font-semibold text-[var(--status-finalized)] hover:opacity-95"
            >
              <Camera className="h-4 w-4" aria-hidden="true" />
              <span>Đăng ảnh kèm định vị</span>
            </button>
          )}
        </div>
      )}
    </section>
  );
}


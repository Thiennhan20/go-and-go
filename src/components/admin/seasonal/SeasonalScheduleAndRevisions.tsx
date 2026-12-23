"use client";

import { History, LoaderCircle, Trash2 } from "lucide-react";
import { useState } from "react";
import type { AdminSeasonalEventDetailDto } from "@/lib/data/seasonal";
import {
  formatBannerModelBadge,
  formatRevisionSource,
  toDateInputValue,
} from "./seasonal-utils";

interface SeasonalScheduleAndRevisionsProps {
  detail: AdminSeasonalEventDetailDto;
  busyAction: string | null;
  onSaveEventDates: (e: React.FormEvent<HTMLFormElement>) => void;
  onRequestDeleteEvent: () => void;
  onActivateRevision: (revisionId: string, version: number) => void;
  onRequestDeleteRevision: (target: { id: string; version: number }) => void;
}

export function SeasonalScheduleAndRevisions({
  detail,
  busyAction,
  onSaveEventDates,
  onRequestDeleteEvent,
  onActivateRevision,
  onRequestDeleteRevision,
}: SeasonalScheduleAndRevisionsProps) {
  const [failedThumbIds, setFailedThumbIds] = useState<Record<string, boolean>>({});

  return (
    <div className="grid gap-5 md:grid-cols-2">
      <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold">Chỉnh lịch &amp; gợi ý dịp lễ</h3>
          <button
            type="button"
            disabled={busyAction === "delete_event"}
            onClick={onRequestDeleteEvent}
            className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)] disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            Xóa dịp
          </button>
        </div>

        <form
          key={`${detail.event.id}-${detail.event.updatedAt}`}
          onSubmit={onSaveEventDates}
          className="space-y-3 text-xs"
        >
          <label className="block space-y-1">
            <span className="font-semibold text-[var(--ink-secondary)]">Tên dịp lễ</span>
            <input
              type="text"
              name="name"
              required
              maxLength={80}
              defaultValue={detail.event.name}
              className="min-h-10 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-2.5"
            />
          </label>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="font-semibold text-[var(--ink-secondary)]">Bắt đầu (00:00 VN)</span>
              <input
                type="date"
                name="startsAt"
                defaultValue={toDateInputValue(detail.event.startsAt)}
                className="min-h-10 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-2.5"
              />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold text-[var(--ink-secondary)]">
                Kết thúc (00:00 VN)
              </span>
              <input
                type="date"
                name="endsAt"
                defaultValue={toDateInputValue(detail.event.endsAt)}
                className="min-h-10 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-2.5"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-3">
            <label className="block space-y-1">
              <span className="font-semibold text-[var(--ink-secondary)]">
                Tự tạo trước (số ngày)
              </span>
              <input
                type="number"
                name="leadDays"
                min={0}
                max={30}
                defaultValue={detail.event.leadDays}
                className="min-h-10 w-28 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-2.5"
              />
            </label>
            <div className="flex flex-wrap items-center gap-3 pb-1.5">
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[var(--ink-secondary)]">
                <input
                  type="checkbox"
                  name="autoGenerate"
                  defaultChecked={detail.event.autoGenerate}
                  className="h-4 w-4 accent-[var(--accent-brick)]"
                />
                <span>Tự tạo bằng Cron</span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[var(--ink-secondary)]">
                <input
                  type="checkbox"
                  name="generateBanner"
                  defaultChecked={detail.event.generateBanner}
                  className="h-4 w-4 accent-[var(--accent-brick)]"
                />
                <span>Kèm ảnh banner AI</span>
              </label>
            </div>
          </div>

          <label className="block space-y-1">
            <span className="font-semibold text-[var(--ink-secondary)]">Gợi ý cho Gemini</span>
            <textarea
              name="occasionHint"
              rows={2}
              defaultValue={detail.event.occasionHint}
              className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-2.5 py-2"
            />
          </label>

          <button
            type="submit"
            disabled={busyAction === "save_event"}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-4 font-semibold hover:bg-[var(--bg-subtle)] disabled:opacity-50"
          >
            {busyAction === "save_event" && (
              <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            )}
            {busyAction === "save_event" ? "Đang lưu…" : "Lưu lịch"}
          </button>
        </form>
      </section>

      <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5 space-y-3">
        <h3 className="flex items-center gap-2 text-sm font-bold">
          <History className="h-4 w-4 text-[var(--accent-brick)]" aria-hidden="true" />
          Phiên bản đã tạo ({detail.revisions.length})
        </h3>

        {detail.revisions.length === 0 ? (
          <p className="text-xs text-[var(--ink-muted)]">Chưa có phiên bản nào cho dịp này.</p>
        ) : (
          <ul className="max-h-60 space-y-2 overflow-y-auto">
            {detail.revisions.map((rev) => {
              const isActive = rev.id === detail.event.activeRevisionId;
              const modelBadge = formatBannerModelBadge(rev.modelImage);
              const showThumb = Boolean(rev.bannerUrl) && !failedThumbIds[rev.id];
              return (
                <li
                  key={rev.id}
                  className={`space-y-1.5 rounded-xl border p-3 text-xs ${
                    isActive
                      ? "border-[var(--status-finalized)] bg-[var(--status-finalized-soft)]/50"
                      : "border-[var(--border-paper)] bg-[var(--bg-paper)]"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      {showThumb && (
                        <img
                          src={rev.bannerUrl!}
                          alt={`Banner v${rev.version}`}
                          loading="lazy"
                          onError={() =>
                            setFailedThumbIds((prev) => ({ ...prev, [rev.id]: true }))
                          }
                          className="h-7 w-12 shrink-0 rounded-md border border-[var(--border-paper)] object-cover"
                        />
                      )}
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold">
                            v{rev.version}{" "}
                            <span className="font-normal text-[var(--ink-muted)]">
                              · {formatRevisionSource(rev.source)}
                            </span>
                          </span>
                          {modelBadge && (
                            <span className="rounded-full bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--ink-secondary)]">
                              {modelBadge}
                            </span>
                          )}
                        </div>
                        {rev.summary && (
                          <p className="line-clamp-2 text-[var(--ink-secondary)]">{rev.summary}</p>
                        )}
                      </div>
                    </div>
                    {isActive ? (
                      <span className="shrink-0 font-semibold text-[var(--status-finalized)]">
                        Đang chọn
                      </span>
                    ) : (
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          disabled={busyAction === `rev-${rev.id}`}
                          onClick={() => onActivateRevision(rev.id, rev.version)}
                          className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 font-semibold text-[var(--accent-brick)] hover:bg-[var(--accent-brick-soft)] disabled:opacity-50"
                        >
                          {busyAction === `rev-${rev.id}` && (
                            <LoaderCircle className="h-3 w-3 animate-spin" aria-hidden="true" />
                          )}
                          {busyAction === `rev-${rev.id}` ? "Đang đổi…" : "Khôi phục"}
                        </button>
                        <button
                          type="button"
                          disabled={busyAction === `del-rev-${rev.id}`}
                          aria-label={`Xóa phiên bản v${rev.version}`}
                          onClick={() =>
                            onRequestDeleteRevision({ id: rev.id, version: rev.version })
                          }
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)] disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}


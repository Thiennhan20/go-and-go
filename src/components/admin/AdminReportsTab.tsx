"use client";

import { CheckCircle2, Film, Flag, Loader2, Play, Trash2, XCircle } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import type {
  AdminContentReportItem,
  AdminReportStatusFilter,
  AdminReportsPageResult,
} from "@/lib/data/admin";
import { mergeUniqueById } from "@/lib/client/pagination";
import { useAbortableRequest } from "@/lib/client/use-abortable-request";
import {
  MAX_REPORT_DETAILS_LENGTH,
  REPORT_REASON_LABELS,
  REPORT_STATUS_LABELS,
} from "@/lib/domain/reports";

interface AdminReportsTabProps {
  initialReports: AdminReportsPageResult;
  formatVnDateTime: (iso: string) => string;
  onNotice: (msg: string) => void;
  onError: (msg: string | null) => void;
  onOpenCountChange: (count: number) => void;
}

export function AdminReportsTab({
  initialReports,
  formatVnDateTime,
  onNotice,
  onError,
  onOpenCountChange,
}: AdminReportsTabProps) {
  const [statusFilter, setStatusFilter] = useState<AdminReportStatusFilter>("open");
  const [items, setItems] = useState<AdminContentReportItem[]>(initialReports.items);
  const [cursor, setCursor] = useState<string | null>(initialReports.nextCursor);
  const [hasMore, setHasMore] = useState<boolean>(initialReports.hasMore);
  const [migrationMissing, setMigrationMissing] = useState<boolean>(
    Boolean(initialReports.migrationMissing),
  );
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [noteById, setNoteById] = useState<Record<string, string>>({});
  const [previewItem, setPreviewItem] = useState<AdminContentReportItem | null>(null);

  const req = useAbortableRequest();

  async function fetchReports(
    nextStatus: AdminReportStatusFilter,
    nextCursor?: string | null,
    append = false,
  ) {
    const reqState = req.begin();
    setLoading(true);
    onError(null);
    try {
      const sp = new URLSearchParams({ status: nextStatus, limit: "24" });
      if (nextCursor) sp.set("cursor", nextCursor);
      const res = await fetch(`/api/admin/moderation/reports?${sp.toString()}`, {
        cache: "no-store",
        signal: reqState.signal,
      });
      const data = (await res.json().catch(() => ({}))) as Partial<AdminReportsPageResult> & {
        error?: { message?: string };
      };
      if (!reqState.isLatest()) return;
      if (!res.ok) {
        onError(data.error?.message || "Không thể tải danh sách báo cáo.");
        return;
      }
      const incoming = Array.isArray(data.items) ? data.items : [];
      setItems((prev) => (append ? mergeUniqueById(prev, incoming, (r) => r.id) : incoming));
      setCursor(data.nextCursor ?? null);
      setHasMore(Boolean(data.hasMore));
      setMigrationMissing(Boolean(data.migrationMissing));
      if (typeof data.openCount === "number") {
        onOpenCountChange(data.openCount);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (reqState.isLatest()) onError("Mất kết nối khi tải báo cáo vi phạm.");
    } finally {
      reqState.finish();
      if (reqState.isLatest()) setLoading(false);
    }
  }

  async function handleReview(
    report: AdminContentReportItem,
    action: "dismiss" | "resolve" | "resolve_and_delete",
  ) {
    if (busyId) return;
    setBusyId(report.id);
    onError(null);
    try {
      const resolutionNote = (noteById[report.id] ?? "").trim() || null;
      const res = await fetch("/api/admin/moderation/reports", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reportId: report.id,
          action,
          resolutionNote,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: { message?: string };
        updatedCount?: number;
      };
      if (!res.ok) {
        onError(data.error?.message || "Không thể xử lý báo cáo.");
        return;
      }
      onNotice(
        action === "dismiss"
          ? "Đã bỏ qua báo cáo."
          : action === "resolve_and_delete"
            ? "Đã đưa nội dung vào thùng rác và đóng báo cáo."
            : "Đã đánh dấu báo cáo đã xử lý.",
      );
      await fetchReports(statusFilter);
    } catch {
      onError("Mất kết nối khi xử lý báo cáo.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
        {(
          [
            ["open", "Chờ xử lý"],
            ["resolved", "Đã xử lý"],
            ["dismissed", "Đã bỏ qua"],
            ["all", "Tất cả"],
          ] as const
        ).map(([val, label]) => (
          <button
            key={val}
            type="button"
            aria-pressed={statusFilter === val}
            onClick={() => {
              setStatusFilter(val);
              void fetchReports(val);
            }}
            className={`min-h-9 rounded-full px-3 transition-colors ${
              statusFilter === val
                ? val === "open"
                  ? "bg-amber-600 text-white"
                  : "bg-[var(--ink-primary)] text-[var(--bg-paper)]"
                : "border border-[var(--border-paper)] bg-[var(--bg-paper)] text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
            }`}
          >
            {label}
          </button>
        ))}
        {loading && <Loader2 className="ml-1 h-4 w-4 animate-spin text-[var(--ink-muted)]" aria-hidden="true" />}
      </div>

      {migrationMissing && (
        <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-200">
          Bảng <code>content_reports</code> chưa được tạo. Hãy chạy file{" "}
          <code>supabase/migrations/0024_pin_rooms_and_content_reports.sql</code> trên Supabase SQL
          Editor để kích hoạt tính năng báo cáo vi phạm.
        </div>
      )}

      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--border-paper)] bg-[var(--bg-surface)] px-4 py-10 text-center text-sm text-[var(--ink-muted)]">
          Chưa có báo cáo vi phạm nào khớp bộ lọc.
        </div>
      ) : (
        <ul className="space-y-3">
          {items.map((r) => {
            const busy = busyId === r.id;
            return (
              <li
                key={r.id}
                className="space-y-3 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 font-semibold text-amber-700 dark:text-amber-300">
                      <Flag className="h-3 w-3" aria-hidden="true" />
                      <span>{REPORT_REASON_LABELS[r.reason]}</span>
                    </span>
                    <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 font-semibold text-[var(--ink-secondary)]">
                      {r.targetType === "comment"
                        ? "Bình luận"
                        : r.targetMediaType === "video"
                          ? "Video"
                          : "Ảnh"}
                    </span>
                    <span className="rounded-full border border-[var(--border-paper)] px-2 py-0.5 font-semibold text-[var(--ink-muted)]">
                      {REPORT_STATUS_LABELS[r.status]}
                    </span>
                  </div>
                  <span className="tabular-nums text-[var(--ink-muted)]">
                    {formatVnDateTime(r.createdAt)}
                  </span>
                </div>

                <div className="flex flex-col gap-3 sm:flex-row">
                  {r.targetType === "photo" && !r.targetMissing && (
                    <button
                      type="button"
                      onClick={() => setPreviewItem(r)}
                      className="relative h-24 w-24 shrink-0 overflow-hidden rounded-xl border border-[var(--border-paper)] bg-zinc-900"
                    >
                      {r.targetMediaType === "video" && !r.targetThumbnailUrl ? (
                        <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-white">
                          <Play className="h-5 w-5 fill-current" aria-hidden="true" />
                          <span className="inline-flex items-center gap-1 text-[10px]">
                            <Film className="h-3 w-3" aria-hidden="true" />
                            <span>Video</span>
                          </span>
                        </div>
                      ) : (
                        <>
                          <img
                            src={r.targetThumbnailUrl || r.targetSignedUrl || ""}
                            alt="Nội dung bị báo cáo"
                            className={`h-full w-full object-cover ${r.targetDeleted ? "grayscale" : ""}`}
                          />
                          {r.targetMediaType === "video" && (
                            <span className="absolute inset-0 flex items-center justify-center bg-black/25 text-white">
                              <Play className="h-5 w-5 fill-current" aria-hidden="true" />
                            </span>
                          )}
                        </>
                      )}
                    </button>
                  )}

                  <div className="min-w-0 flex-1 space-y-1.5 text-xs">
                    <p className="text-[var(--ink-secondary)]">
                      Người báo cáo:{" "}
                      <strong className="text-[var(--ink-primary)]">{r.reporterName}</strong>{" "}
                      <span className="text-[var(--ink-muted)]">({r.reporterEmail})</span> · Phòng:{" "}
                      <Link
                        href={`/admin/rooms/${r.groupId}`}
                        className="font-semibold text-[var(--accent-brick)] hover:underline"
                      >
                        {r.groupName}
                      </Link>
                    </p>
                    {r.details && (
                      <p className="rounded-lg bg-[var(--bg-paper)] px-2.5 py-1.5 text-[var(--ink-primary)]">
                        Ghi chú: {r.details}
                      </p>
                    )}
                    <div className="rounded-lg border border-[var(--border-paper)] bg-[var(--bg-paper)] px-2.5 py-1.5">
                      {r.targetMissing ? (
                        <span className="italic text-[var(--ink-muted)]">
                          Nội dung đã bị xóa vĩnh viễn.
                        </span>
                      ) : r.targetDeleted ? (
                        <span className="font-semibold text-[var(--status-danger)]">
                          Nội dung đang nằm trong thùng rác (đã xóa mềm).
                        </span>
                      ) : (
                        <span className="text-[var(--ink-secondary)]">
                          Tác giả:{" "}
                          <strong className="text-[var(--ink-primary)]">
                            {r.targetAuthorName || "Thành viên"}
                          </strong>
                          {r.targetCaptionOrContent ? ` — “${r.targetCaptionOrContent}”` : ""}
                        </span>
                      )}
                    </div>
                    {r.reviewedAt && (
                      <p className="text-[11px] text-[var(--ink-muted)]">
                        Xử lý bởi {r.reviewedByName || "Admin"} lúc {formatVnDateTime(r.reviewedAt)}
                        {r.resolutionNote ? ` · Ghi chú: ${r.resolutionNote}` : ""}
                      </p>
                    )}
                  </div>
                </div>

                {r.status === "open" && (
                  <div className="flex flex-col gap-2 border-t border-[var(--border-paper)] pt-3 sm:flex-row sm:items-center">
                    <input
                      type="text"
                      maxLength={MAX_REPORT_DETAILS_LENGTH}
                      value={noteById[r.id] ?? ""}
                      onChange={(e) => setNoteById((prev) => ({ ...prev, [r.id]: e.target.value }))}
                      placeholder="Ghi chú xử lý (tùy chọn)..."
                      className="min-h-9 min-w-0 flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-paper)] px-2.5 text-xs"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleReview(r, "dismiss")}
                        className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3 text-xs font-semibold hover:bg-[var(--bg-subtle)] disabled:opacity-50"
                      >
                        <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Bỏ qua</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleReview(r, "resolve")}
                        className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-[var(--status-finalized-solid)] px-3 text-xs font-semibold text-white disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Đã xử lý</span>
                      </button>
                      {!r.targetDeleted && !r.targetMissing && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleReview(r, "resolve_and_delete")}
                          className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-[var(--status-danger-solid)] px-3 text-xs font-semibold text-white disabled:opacity-50"
                        >
                          {busy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          <span>Gỡ nội dung</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {hasMore && (
        <div className="text-center">
          <button
            type="button"
            disabled={loading}
            onClick={() => void fetchReports(statusFilter, cursor, true)}
            className="min-h-11 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-5 text-sm font-semibold"
          >
            Tải thêm báo cáo
          </button>
        </div>
      )}

      {previewItem && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setPreviewItem(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-2xl overflow-hidden rounded-2xl bg-[var(--bg-surface)] p-4 text-center space-y-3"
          >
            {previewItem.targetMediaType === "video" && previewItem.targetSignedUrl ? (
              <video
                src={previewItem.targetSignedUrl}
                poster={previewItem.targetThumbnailUrl || undefined}
                controls
                playsInline
                className="mx-auto max-h-[70dvh] rounded-xl bg-black"
              />
            ) : (
              <img
                src={previewItem.targetSignedUrl || previewItem.targetThumbnailUrl || ""}
                alt="Xem trước nội dung bị báo cáo"
                className="mx-auto max-h-[70dvh] rounded-xl object-contain"
              />
            )}
            <button
              type="button"
              onClick={() => setPreviewItem(null)}
              className="min-h-10 rounded-xl border border-[var(--border-strong)] px-4 text-xs font-semibold"
            >
              Đóng
            </button>
          </div>
        </div>
      )}
    </div>
  );
}


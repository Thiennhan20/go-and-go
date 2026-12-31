"use client";

import { Flag, Loader2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { ModalFrame } from "@/components/ui/ModalFrame";
import { useBodyScrollLock } from "@/lib/client/use-body-scroll-lock";
import {
  MAX_REPORT_DETAILS_LENGTH,
  REPORT_REASON_LABELS,
  REPORT_REASONS,
  type ReportReason,
  type ReportTargetType,
} from "@/lib/domain/reports";

interface ReportContentModalProps {
  open: boolean;
  groupId: string;
  targetType: ReportTargetType;
  targetId: string;
  targetLabel?: string;
  onClose: () => void;
  onSubmitted: (message: string) => void;
}

export function ReportContentModal({
  open,
  groupId,
  targetType,
  targetId,
  targetLabel,
  onClose,
  onSubmitted,
}: ReportContentModalProps) {
  const [reason, setReason] = useState<ReportReason>("inappropriate");
  const [details, setDetails] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useBodyScrollLock(open);

  useEffect(() => {
    if (open) {
      setReason("inappropriate");
      setDetails("");
      setError(null);
      setSubmitting(false);
    }
  }, [open, targetId]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/groups/${groupId}/reports`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetType,
          targetId,
          reason,
          details: details.trim() || null,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(data.error?.message || "Không thể gửi báo cáo lúc này.");
        return;
      }
      onSubmitted("Đã gửi báo cáo tới Quản trị viên. Cảm ơn bạn đã đóng góp!");
      onClose();
    } catch {
      setError("Mất kết nối mạng khi gửi báo cáo. Vui lòng thử lại.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ModalFrame
      titleId="report-content-title"
      size="md"
      onClose={onClose}
      disableDismiss={submitting}
    >
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-paper)] px-5 py-3.5">
        <div className="flex min-w-0 items-center gap-2">
          <Flag className="h-4 w-4 shrink-0 text-[var(--status-danger)]" aria-hidden="true" />
          <h2 id="report-content-title" className="truncate text-base font-bold text-[var(--ink-primary)]">
            Báo cáo {targetType === "comment" ? "bình luận" : "nội dung"}
          </h2>
        </div>
        <button
          type="button"
          disabled={submitting}
          onClick={onClose}
          aria-label="Đóng hộp thoại báo cáo"
          className="flex min-h-10 min-w-10 items-center justify-center rounded-xl text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </header>

      <form onSubmit={handleSubmit} className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
        {targetLabel && (
          <p className="rounded-xl bg-[var(--bg-paper)] px-3 py-2 text-xs text-[var(--ink-secondary)]">
            Đối tượng: <strong className="text-[var(--ink-primary)]">{targetLabel}</strong>
          </p>
        )}

        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold text-[var(--ink-primary)]">
            Chọn lý do báo cáo
          </legend>
          <div className="space-y-1.5">
            {REPORT_REASONS.map((r) => (
              <label
                key={r}
                className={`flex cursor-pointer items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm transition-colors ${
                  reason === r
                    ? "border-[var(--accent-brick)] bg-[var(--accent-brick-soft)]/50 font-medium text-[var(--ink-primary)]"
                    : "border-[var(--border-paper)] bg-[var(--bg-surface)] text-[var(--ink-secondary)] hover:bg-[var(--bg-paper)]"
                }`}
              >
                <input
                  type="radio"
                  name="report-reason"
                  value={r}
                  checked={reason === r}
                  onChange={() => setReason(r)}
                  disabled={submitting}
                  className="h-4 w-4 accent-[var(--accent-brick)]"
                />
                <span>{REPORT_REASON_LABELS[r]}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="space-y-1">
          <label
            htmlFor="report-details"
            className="block text-sm font-semibold text-[var(--ink-primary)]"
          >
            Mô tả thêm (không bắt buộc)
          </label>
          <textarea
            id="report-details"
            rows={3}
            maxLength={MAX_REPORT_DETAILS_LENGTH}
            disabled={submitting}
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            placeholder="Ghi ngắn gọn vấn đề bạn gặp phải..."
            className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm"
          />
          <p className="text-right text-[11px] tabular-nums text-[var(--ink-muted)]">
            {details.length}/{MAX_REPORT_DETAILS_LENGTH}
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] px-3 py-2 text-xs text-[var(--status-danger)]"
          >
            {error}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="min-h-11 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-4 text-sm font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[var(--status-danger-solid)] px-5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            <span>Gửi báo cáo</span>
          </button>
        </div>
      </form>
    </ModalFrame>
  );
}


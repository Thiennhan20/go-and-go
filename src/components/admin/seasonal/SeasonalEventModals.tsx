"use client";

import { AlertTriangle, LoaderCircle, X } from "lucide-react";
import { ModalFrame } from "@/components/ui/ModalFrame";
import type { AdminSeasonalEventDetailDto } from "@/lib/data/seasonal";

interface SeasonalEventModalsProps {
  detail: AdminSeasonalEventDetailDto | null;
  busyAction: string | null;
  deleteRevisionTarget: { id: string; version: number } | null;
  onCloseDeleteRevision: () => void;
  onConfirmDeleteRevision: (revisionId: string, version: number) => void;
  deleteConfirmOpen: boolean;
  deleteError: string | null;
  onCloseDeleteEvent: () => void;
  onConfirmDeleteEvent: () => void;
  createOpen: boolean;
  createError: string | null;
  newName: string;
  newHint: string;
  newStart: string;
  newEnd: string;
  newLeadDays: number;
  newGenerateBanner: boolean;
  onCloseCreate: () => void;
  onNewNameChange: (val: string) => void;
  onNewHintChange: (val: string) => void;
  onNewStartChange: (val: string) => void;
  onNewEndChange: (val: string) => void;
  onNewLeadDaysChange: (val: number) => void;
  onNewGenerateBannerChange: (val: boolean) => void;
  onSubmitCreate: (e: React.FormEvent) => void;
}

export function SeasonalEventModals({
  detail,
  busyAction,
  deleteRevisionTarget,
  onCloseDeleteRevision,
  onConfirmDeleteRevision,
  deleteConfirmOpen,
  deleteError,
  onCloseDeleteEvent,
  onConfirmDeleteEvent,
  createOpen,
  createError,
  newName,
  newHint,
  newStart,
  newEnd,
  newLeadDays,
  newGenerateBanner,
  onCloseCreate,
  onNewNameChange,
  onNewHintChange,
  onNewStartChange,
  onNewEndChange,
  onNewLeadDaysChange,
  onNewGenerateBannerChange,
  onSubmitCreate,
}: SeasonalEventModalsProps) {
  return (
    <>
      {deleteRevisionTarget && (
        <ModalFrame
          titleId="admin-delete-rev-title"
          size="md"
          onClose={onCloseDeleteRevision}
          disableDismiss={busyAction === `del-rev-${deleteRevisionTarget.id}`}
        >
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-paper)] px-5 py-4">
            <h2 id="admin-delete-rev-title" className="text-base font-bold">
              Xóa phiên bản v{deleteRevisionTarget.version}?
            </h2>
            <button
              type="button"
              disabled={busyAction === `del-rev-${deleteRevisionTarget.id}`}
              onClick={onCloseDeleteRevision}
              aria-label="Đóng"
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          <div className="space-y-4 p-5 text-sm">
            <div className="flex items-start gap-2.5 rounded-xl border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] p-3 text-xs text-[var(--status-danger)]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p>
                Phiên bản <strong>v{deleteRevisionTarget.version}</strong> sẽ bị xóa vĩnh viễn. Ảnh
                banner trên R2 (nếu không còn phiên bản khác dùng) cũng sẽ được dọn sạch.
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={busyAction === `del-rev-${deleteRevisionTarget.id}`}
                onClick={onCloseDeleteRevision}
                className="min-h-10 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-4 text-xs font-semibold"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={busyAction === `del-rev-${deleteRevisionTarget.id}`}
                onClick={() =>
                  onConfirmDeleteRevision(deleteRevisionTarget.id, deleteRevisionTarget.version)
                }
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--status-danger-solid)] px-4 text-xs font-semibold text-white"
              >
                {busyAction === `del-rev-${deleteRevisionTarget.id}` && (
                  <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                )}
                <span>Xóa phiên bản</span>
              </button>
            </div>
          </div>
        </ModalFrame>
      )}

      {deleteConfirmOpen && detail && (
        <ModalFrame
          titleId="admin-delete-seasonal-title"
          size="md"
          onClose={onCloseDeleteEvent}
          disableDismiss={busyAction === "delete_event"}
        >
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-paper)] px-5 py-4">
            <h2
              id="admin-delete-seasonal-title"
              className="text-lg font-bold text-[var(--ink-primary)]"
            >
              Xác nhận xóa dịp lễ
            </h2>
            <button
              type="button"
              disabled={busyAction === "delete_event"}
              onClick={onCloseDeleteEvent}
              aria-label="Đóng"
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-5">
            <div className="flex items-start gap-3 rounded-xl border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] p-3.5 text-sm text-[var(--status-danger)]">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <div className="min-w-0 space-y-1">
                <p className="break-words font-semibold">
                  Bạn sắp xóa vĩnh viễn dịp &ldquo;{detail.event.name}&rdquo;
                </p>
                <p className="text-xs opacity-90">
                  Toàn bộ {detail.revisions.length} phiên bản hiệu ứng, ảnh banner trên Cloudflare
                  R2 và lịch sử chat Gemini của dịp lễ này sẽ bị xóa vĩnh viễn.
                </p>
              </div>
            </div>
            {deleteError && (
              <div
                role="alert"
                className="rounded-xl border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--status-danger)]"
              >
                {deleteError}
              </div>
            )}
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={busyAction === "delete_event"}
                onClick={onCloseDeleteEvent}
                className="min-h-11 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-4 text-sm font-semibold hover:bg-[var(--bg-subtle)] disabled:opacity-50"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={busyAction === "delete_event"}
                onClick={onConfirmDeleteEvent}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[var(--status-danger-solid)] px-4 text-sm font-semibold text-white hover:bg-[var(--status-danger-solid-hover)] disabled:opacity-60"
              >
                {busyAction === "delete_event" && (
                  <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                )}
                {busyAction === "delete_event" ? "Đang xóa…" : "Xóa vĩnh viễn"}
              </button>
            </div>
          </div>
        </ModalFrame>
      )}

      {createOpen && (
        <ModalFrame
          titleId="create-seasonal-title"
          size="md"
          onClose={onCloseCreate}
          disableDismiss={busyAction === "create_event"}
        >
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-paper)] px-5 py-4">
            <h2 id="create-seasonal-title" className="text-lg font-bold">
              Thêm dịp lễ mới
            </h2>
            <button
              type="button"
              disabled={busyAction === "create_event"}
              onClick={onCloseCreate}
              aria-label="Đóng"
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          <form
            onSubmit={onSubmitCreate}
            className="min-h-0 flex-1 space-y-3.5 overflow-y-auto overscroll-contain p-5 text-sm"
          >
            <label className="block space-y-1">
              <span className="text-xs font-semibold">Tên dịp lễ *</span>
              <input
                type="text"
                required
                maxLength={80}
                value={newName}
                onChange={(e) => onNewNameChange(e.target.value)}
                placeholder="Ví dụ: Trung Thu 2028"
                className="min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-semibold">Gợi ý phong cách cho Gemini</span>
              <textarea
                rows={2}
                maxLength={320}
                value={newHint}
                onChange={(e) => onNewHintChange(e.target.value)}
                placeholder="Màu sắc, họa tiết đặc trưng, không khí..."
                className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3 py-2"
              />
            </label>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-xs font-semibold">Bắt đầu</span>
                <input
                  type="date"
                  required
                  value={newStart}
                  onChange={(e) => onNewStartChange(e.target.value)}
                  className="min-h-10 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-2.5 text-xs"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold">Kết thúc</span>
                <input
                  type="date"
                  required
                  value={newEnd}
                  onChange={(e) => onNewEndChange(e.target.value)}
                  className="min-h-10 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-2.5 text-xs"
                />
              </label>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 text-xs">
                <span>Tạo trước:</span>
                <input
                  type="number"
                  min={0}
                  max={30}
                  value={newLeadDays}
                  onChange={(e) => onNewLeadDaysChange(Number(e.target.value))}
                  className="min-h-9 w-16 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-paper)] px-2"
                />
                <span>ngày</span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={newGenerateBanner}
                  onChange={(e) => onNewGenerateBannerChange(e.target.checked)}
                  className="h-4 w-4 accent-[var(--accent-brick)]"
                />
                Kèm ảnh banner AI
              </label>
            </div>
            {createError && (
              <div
                role="alert"
                className="rounded-xl border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--status-danger)]"
              >
                {createError}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={busyAction === "create_event"}
                onClick={onCloseCreate}
                className="min-h-10 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-4 text-xs font-semibold disabled:opacity-50"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={busyAction === "create_event"}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--accent-brick-solid)] px-4 text-xs font-semibold text-white hover:bg-[var(--accent-brick-solid-hover)] disabled:opacity-60"
              >
                {busyAction === "create_event" && (
                  <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                )}
                {busyAction === "create_event" ? "Đang tạo…" : "Thêm dịp lễ"}
              </button>
            </div>
          </form>
        </ModalFrame>
      )}
    </>
  );
}


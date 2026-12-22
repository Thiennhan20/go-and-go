"use client";

import { ClipboardList } from "lucide-react";
import { useState } from "react";
import type { AdminAuditLogItem } from "@/lib/data/admin";
import type { PaginatedResult } from "@/lib/domain/types";

interface AdminAuditClientProps {
  initialPage: PaginatedResult<AdminAuditLogItem>;
}

function formatVietnamDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat("vi-VN", {
      timeZone: "Asia/Ho_Chi_Minh",
      dateStyle: "short",
      timeStyle: "medium",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

const ACTION_FILTER_OPTIONS = [
  { value: "all", label: "Tất cả hành động" },
  { value: "room.delete", label: "Xóa phòng (room.delete)" },
  { value: "seasonal.event.generate", label: "Tạo hiệu ứng AI (seasonal.event.generate)" },
  { value: "seasonal.chat.refine", label: "Chat sửa hiệu ứng (seasonal.chat.refine)" },
  { value: "seasonal.banner.upload", label: "Tải ảnh banner (seasonal.banner.upload)" },
  { value: "seasonal.settings.update", label: "Đổi cài đặt mùa lễ (seasonal.settings.update)" },
  { value: "seasonal.event.create", label: "Thêm dịp lễ (seasonal.event.create)" },
  { value: "seasonal.event.update", label: "Sửa dịp lễ (seasonal.event.update)" },
  { value: "seasonal.event.delete", label: "Xóa dịp lễ (seasonal.event.delete)" },
  { value: "seasonal.revision.activate", label: "Khôi phục phiên bản (seasonal.revision.activate)" },
  { value: "seasonal.prepare.run", label: "Chạy lịch chuẩn bị (seasonal.prepare.run)" },
] as const;

export function AdminAuditClient({ initialPage }: AdminAuditClientProps) {
  const [items, setItems] = useState<AdminAuditLogItem[]>(initialPage.items);
  const [nextCursor, setNextCursor] = useState<string | null>(initialPage.nextCursor);
  const [hasMore, setHasMore] = useState<boolean>(initialPage.hasMore);
  const [actionFilter, setActionFilter] = useState<string>("all");
  const [loadingFilter, setLoadingFilter] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function fetchAuditLogs(opts: {
    action: string;
    cursor?: string | null;
    append?: boolean;
  }) {
    if (opts.append) {
      setLoadingMore(true);
    } else {
      setLoadingFilter(true);
    }
    setError(null);
    try {
      const sp = new URLSearchParams();
      sp.set("limit", "25");
      if (opts.action && opts.action !== "all") sp.set("action", opts.action);
      if (opts.cursor) sp.set("cursor", opts.cursor);

      const res = await fetch(`/api/admin/audit?${sp.toString()}`, { cache: "no-store" });
      const data = (await res.json().catch(() => ({}))) as Partial<
        PaginatedResult<AdminAuditLogItem>
      > & { error?: { message?: string } };
      if (!res.ok) {
        setError(data.error?.message || "Không thể tải thêm nhật ký.");
        return;
      }
      const incoming = Array.isArray(data.items) ? data.items : [];
      setItems((prev) => (opts.append ? [...prev, ...incoming] : incoming));
      setNextCursor(data.nextCursor ?? null);
      setHasMore(Boolean(data.hasMore));
    } catch {
      setError("Mất kết nối khi tải nhật ký.");
    } finally {
      setLoadingFilter(false);
      setLoadingMore(false);
    }
  }

  function handleActionFilterChange(nextAction: string) {
    setActionFilter(nextAction);
    void fetchAuditLogs({ action: nextAction });
  }

  async function handleLoadMore() {
    if (!hasMore || !nextCursor || loadingMore || loadingFilter) return;
    await fetchAuditLogs({ action: actionFilter, cursor: nextCursor, append: true });
  }

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ClipboardList className="h-5 w-5 text-[var(--accent-brick)]" aria-hidden="true" />
            <h1 className="text-xl font-bold tracking-[-0.02em]">Nhật ký quản trị</h1>
          </div>
          <p className="text-xs text-[var(--ink-secondary)]">
            Ghi nhận tự động mọi thao tác quản trị (chỉ thêm mới, không chỉnh sửa từ phía ứng dụng).
          </p>
        </div>

        <label className="flex shrink-0 flex-col gap-1 text-xs font-semibold text-[var(--ink-secondary)]">
          <span>Lọc hành động</span>
          <select
            value={actionFilter}
            disabled={loadingFilter}
            onChange={(e) => handleActionFilterChange(e.target.value)}
            className="min-h-10 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3 text-xs font-semibold text-[var(--ink-primary)]"
          >
            {ACTION_FILTER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] px-4 py-3 text-sm text-[var(--status-danger)]"
        >
          {error}
        </div>
      )}

      {loadingFilter ? (
        <div className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] px-4 py-10 text-center text-sm text-[var(--ink-muted)]">
          Đang lọc nhật ký…
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--border-paper)] bg-[var(--bg-surface)] px-4 py-10 text-center text-sm text-[var(--ink-muted)]">
          Chưa có bản ghi nhật ký nào.
        </div>
      ) : (
        <ul className="space-y-2.5">
          {items.map((log) => (
            <li
              key={log.id}
              className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-4 space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <code className="rounded-lg bg-[var(--accent-brick-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--accent-brick)]">
                    {log.action}
                  </code>
                  <span className="text-xs font-semibold text-[var(--ink-secondary)]">
                    {log.targetType}
                    {log.targetId ? ` (${log.targetId})` : ""}
                  </span>
                </div>
                <span className="text-xs tabular-nums text-[var(--ink-muted)]">
                  {formatVietnamDateTime(log.createdAt)}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--ink-secondary)]">
                <span>
                  Thực hiện bởi:{" "}
                  <strong className="font-semibold text-[var(--ink-primary)]">
                    {log.actorEmail || log.actorUserId || "Hệ thống"}
                  </strong>
                </span>
                {log.ipAddress && <span>IP: {log.ipAddress}</span>}
              </div>

              {Object.keys(log.metadata).length > 0 && (
                <pre className="overflow-x-auto rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] p-2.5 text-[11px] text-[var(--ink-secondary)]">
                  {JSON.stringify(log.metadata, null, 2)}
                </pre>
              )}
            </li>
          ))}
        </ul>
      )}

      {hasMore && (
        <div className="text-center">
          <button
            type="button"
            disabled={loadingMore}
            onClick={() => void handleLoadMore()}
            className="min-h-11 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-5 text-sm font-semibold hover:bg-[var(--bg-subtle)] disabled:opacity-60"
          >
            {loadingMore ? "Đang tải thêm…" : "Tải thêm nhật ký"}
          </button>
        </div>
      )}
    </div>
  );
}


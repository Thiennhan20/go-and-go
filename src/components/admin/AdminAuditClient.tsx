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

export function AdminAuditClient({ initialPage }: AdminAuditClientProps) {
  const [items, setItems] = useState<AdminAuditLogItem[]>(initialPage.items);
  const [nextCursor, setNextCursor] = useState<string | null>(initialPage.nextCursor);
  const [hasMore, setHasMore] = useState<boolean>(initialPage.hasMore);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleLoadMore() {
    if (!hasMore || !nextCursor || loadingMore) return;
    setLoadingMore(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/admin/audit?cursor=${encodeURIComponent(nextCursor)}&limit=25`,
        { cache: "no-store" },
      );
      const data = (await res.json().catch(() => ({}))) as Partial<
        PaginatedResult<AdminAuditLogItem>
      > & { error?: { message?: string } };
      if (!res.ok) {
        setError(data.error?.message || "Không thể tải thêm nhật ký.");
        return;
      }
      const incoming = Array.isArray(data.items) ? data.items : [];
      setItems((prev) => [...prev, ...incoming]);
      setNextCursor(data.nextCursor ?? null);
      setHasMore(Boolean(data.hasMore));
    } catch {
      setError("Mất kết nối khi tải nhật ký.");
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5 space-y-1">
        <div className="flex items-center gap-2">
          <ClipboardList className="h-5 w-5 text-[var(--accent-brick)]" aria-hidden="true" />
          <h1 className="text-xl font-bold tracking-[-0.02em]">Nhật ký quản trị</h1>
        </div>
        <p className="text-xs text-[var(--ink-secondary)]">
          Ghi nhận tự động mọi thao tác quản trị (chỉ thêm mới, không chỉnh sửa từ phía ứng dụng).
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] px-4 py-3 text-sm text-[var(--status-danger)]"
        >
          {error}
        </div>
      )}

      {items.length === 0 ? (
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


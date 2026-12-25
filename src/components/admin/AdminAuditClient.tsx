"use client";

import { ClipboardList, Download, Loader2, Search } from "lucide-react";
import { useState } from "react";
import { SelectMenu, type SelectMenuOption } from "@/components/ui/SelectMenu";
import { ACTIVE_ADMIN_ACTION_LABELS, ADMIN_TARGET_TYPE_LABELS, getAdminActionLabel } from "@/lib/admin/action-labels";
import { mergeUniqueById } from "@/lib/client/pagination";
import { useAbortableRequest } from "@/lib/client/use-abortable-request";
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

const ACTION_FILTER_OPTIONS: SelectMenuOption[] = [
  { value: "all", label: "Tất cả hành động" },
  ...Object.entries(ACTIVE_ADMIN_ACTION_LABELS).map(([value, label]) => ({ value, label })),
];

const TARGET_TYPE_OPTIONS: SelectMenuOption[] = [
  { value: "all", label: "Mọi đối tượng" },
  ...Object.entries(ADMIN_TARGET_TYPE_LABELS).map(([value, label]) => ({ value, label })),
];

export function AdminAuditClient({ initialPage }: AdminAuditClientProps) {
  const [items, setItems] = useState<AdminAuditLogItem[]>(initialPage.items);
  const [nextCursor, setNextCursor] = useState<string | null>(initialPage.nextCursor);
  const [hasMore, setHasMore] = useState<boolean>(initialPage.hasMore);

  const [actionFilter, setActionFilter] = useState<string>("all");
  const [targetTypeFilter, setTargetTypeFilter] = useState<string>("all");
  const [searchQ, setSearchQ] = useState<string>("");
  const [fromDate, setFromDate] = useState<string>("");
  const [toDate, setToDate] = useState<string>("");

  const [loadingFilter, setLoadingFilter] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function buildFilterParams(opts: {
    action: string;
    targetType: string;
    q: string;
    fromDate: string;
    toDate: string;
    cursor?: string | null;
    format?: "csv" | "json";
  }) {
    const sp = new URLSearchParams();
    if (!opts.format) sp.set("limit", "25");
    if (opts.action && opts.action !== "all") sp.set("action", opts.action);
    if (opts.targetType && opts.targetType !== "all") sp.set("targetType", opts.targetType);
    if (opts.q.trim()) sp.set("q", opts.q.trim());
    if (opts.fromDate) sp.set("fromDate", opts.fromDate);
    if (opts.toDate) sp.set("toDate", opts.toDate);
    if (opts.cursor) sp.set("cursor", opts.cursor);
    if (opts.format) sp.set("format", opts.format);
    return sp;
  }

  const auditReq = useAbortableRequest();

  async function fetchAuditLogs(opts: {
    action: string;
    targetType: string;
    q: string;
    fromDate: string;
    toDate: string;
    cursor?: string | null;
    append?: boolean;
  }) {
    const reqState = auditReq.begin();
    if (opts.append) setLoadingMore(true);
    else setLoadingFilter(true);
    setError(null);
    try {
      const sp = buildFilterParams(opts);
      const res = await fetch(`/api/admin/audit?${sp.toString()}`, {
        cache: "no-store",
        signal: reqState.signal,
      });
      const data = (await res.json().catch(() => ({}))) as Partial<
        PaginatedResult<AdminAuditLogItem>
      > & { error?: { message?: string } };
      if (!reqState.isLatest()) return;
      if (!res.ok) {
        setError(data.error?.message || "Không thể tải thêm nhật ký.");
        return;
      }
      const incoming = Array.isArray(data.items) ? data.items : [];
      setItems((prev) =>
        opts.append ? mergeUniqueById(prev, incoming, (l) => l.id) : incoming,
      );
      setNextCursor(data.nextCursor ?? null);
      setHasMore(Boolean(data.hasMore));
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (reqState.isLatest()) setError("Mất kết nối khi tải nhật ký.");
    } finally {
      reqState.finish();
      if (reqState.isLatest()) {
        setLoadingFilter(false);
        setLoadingMore(false);
      }
    }
  }

  function handleExport(format: "csv" | "json") {
    const sp = buildFilterParams({
      action: actionFilter,
      targetType: targetTypeFilter,
      q: searchQ,
      fromDate,
      toDate,
      format,
    });
    window.location.href = `/api/admin/audit?${sp.toString()}`;
  }

  const currentFilters = {
    action: actionFilter,
    targetType: targetTypeFilter,
    q: searchQ,
    fromDate,
    toDate,
  };

  return (
    <div className="space-y-5">
      <div className="space-y-4 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <ClipboardList className="h-5 w-5 text-[var(--accent-brick)]" aria-hidden="true" />
              <h1 className="text-xl font-bold tracking-[-0.02em]">Nhật ký quản trị</h1>
            </div>
            <p className="text-xs text-[var(--ink-secondary)]">
              Lọc theo hành động, đối tượng, email thực hiện, mã mục tiêu hoặc khoảng ngày.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => handleExport("csv")}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3 text-xs font-semibold hover:bg-[var(--bg-subtle)]"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Xuất CSV</span>
            </button>
            <button
              type="button"
              onClick={() => handleExport("json")}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3 text-xs font-semibold hover:bg-[var(--bg-subtle)]"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Xuất JSON</span>
            </button>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void fetchAuditLogs(currentFilters);
          }}
          className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-[1fr_200px_170px_auto]"
        >
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder="Email thực hiện hoặc target ID..."
              className="min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] pl-9 pr-3 text-sm"
            />
          </div>
          <SelectMenu
            ariaLabel="Lọc hành động"
            value={actionFilter}
            options={ACTION_FILTER_OPTIONS}
            disabled={loadingFilter}
            onChange={(nextAction) => {
              setActionFilter(nextAction);
              void fetchAuditLogs({ ...currentFilters, action: nextAction });
            }}
          />
          <SelectMenu
            ariaLabel="Lọc loại đối tượng"
            value={targetTypeFilter}
            options={TARGET_TYPE_OPTIONS}
            disabled={loadingFilter}
            onChange={(nextType) => {
              setTargetTypeFilter(nextType);
              void fetchAuditLogs({ ...currentFilters, targetType: nextType });
            }}
          />
          <button
            type="submit"
            disabled={loadingFilter}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-[var(--ink-primary)] px-4 text-sm font-semibold text-[var(--bg-paper)]"
          >
            {loadingFilter && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            <span>Lọc</span>
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <label className="inline-flex items-center gap-1.5">
            <span className="text-[var(--ink-muted)]">Từ:</span>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="min-h-9 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-paper)] px-2"
            />
          </label>
          <label className="inline-flex items-center gap-1.5">
            <span className="text-[var(--ink-muted)]">Đến:</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="min-h-9 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-paper)] px-2"
            />
          </label>
          {(actionFilter !== "all" ||
            targetTypeFilter !== "all" ||
            searchQ.trim() !== "" ||
            fromDate ||
            toDate) && (
            <button
              type="button"
              onClick={() => {
                setActionFilter("all");
                setTargetTypeFilter("all");
                setSearchQ("");
                setFromDate("");
                setToDate("");
                void fetchAuditLogs({
                  action: "all",
                  targetType: "all",
                  q: "",
                  fromDate: "",
                  toDate: "",
                });
              }}
              className="min-h-9 rounded-lg border border-[var(--border-paper)] px-2.5 font-semibold text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
            >
              Xóa bộ lọc
            </button>
          )}
        </div>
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
        <div
          role="status"
          className="flex items-center justify-center gap-2 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] px-4 py-10 text-sm text-[var(--ink-muted)]"
        >
          <Loader2 className="h-4 w-4 animate-spin text-[var(--accent-brick)]" aria-hidden="true" />
          <span>Đang lọc nhật ký…</span>
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--border-paper)] bg-[var(--bg-surface)] px-4 py-10 text-center text-sm text-[var(--ink-muted)]">
          Không có bản ghi nhật ký nào khớp bộ lọc.
        </div>
      ) : (
        <ul className="space-y-2.5">
          {items.map((log) => (
            <li
              key={log.id}
              className="space-y-2 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="rounded-lg bg-[var(--accent-brick-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--accent-brick)]">
                    {getAdminActionLabel(log.action)}
                  </span>
                  <span className="break-all text-xs text-[var(--ink-secondary)]">
                    <code className="text-[11px] text-[var(--ink-muted)]">{log.action}</code>
                    {" · "}
                    <span className="font-semibold">{log.targetType}</span>
                    {log.targetId ? ` (${log.targetId})` : ""}
                  </span>
                </div>
                <span className="text-xs tabular-nums text-[var(--ink-muted)]">
                  {formatVietnamDateTime(log.createdAt)}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--ink-secondary)]">
                <span className="break-all">
                  Thực hiện bởi:{" "}
                  <strong className="font-semibold text-[var(--ink-primary)]">
                    {log.actorEmail || log.actorUserId || "Hệ thống"}
                  </strong>
                </span>
                {log.ipAddress && <span>IP: {log.ipAddress}</span>}
              </div>

              {Object.keys(log.metadata).length > 0 && (
                <details className="group rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)]">
                  <summary className="flex min-h-9 cursor-pointer items-center px-3 text-xs font-semibold text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]">
                    Xem chi tiết kỹ thuật
                  </summary>
                  <pre className="max-h-48 overflow-auto border-t border-[var(--border-paper)] p-2.5 text-[11px] text-[var(--ink-secondary)]">
                    {JSON.stringify(log.metadata, null, 2)}
                  </pre>
                </details>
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
            onClick={() =>
              void fetchAuditLogs({ ...currentFilters, cursor: nextCursor, append: true })
            }
            className="min-h-11 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-5 text-sm font-semibold hover:bg-[var(--bg-subtle)] disabled:opacity-60"
          >
            {loadingMore ? "Đang tải thêm…" : "Tải thêm nhật ký"}
          </button>
        </div>
      )}
    </div>
  );
}

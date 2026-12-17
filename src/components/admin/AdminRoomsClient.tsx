"use client";

import {
  AlertTriangle,
  ExternalLink,
  Globe,
  Lock,
  Search,
  Trash2,
  Users,
  Camera,
  X,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { ModalFrame } from "@/components/ui/ModalFrame";
import { useBodyScrollLock } from "@/lib/client/use-body-scroll-lock";
import type { AdminRoomListItem } from "@/lib/data/admin";
import type { PaginatedResult } from "@/lib/domain/types";

interface AdminRoomsClientProps {
  initialPage: PaginatedResult<AdminRoomListItem>;
}

function formatVietnamDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat("vi-VN", {
      timeZone: "Asia/Ho_Chi_Minh",
      dateStyle: "short",
      timeStyle: "short",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function AdminRoomsClient({ initialPage }: AdminRoomsClientProps) {
  const [items, setItems] = useState<AdminRoomListItem[]>(initialPage.items);
  const [nextCursor, setNextCursor] = useState<string | null>(initialPage.nextCursor);
  const [hasMore, setHasMore] = useState<boolean>(initialPage.hasMore);

  const [query, setQuery] = useState("");
  const [visibility, setVisibility] = useState<"all" | "public" | "private">("all");
  const [status, setStatus] = useState<"all" | "active" | "expired">("all");

  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [confirmTarget, setConfirmTarget] = useState<AdminRoomListItem | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useBodyScrollLock(Boolean(confirmTarget));

  async function fetchRooms(params: {
    q: string;
    visibility: "all" | "public" | "private";
    status: "all" | "active" | "expired";
    cursor?: string | null;
    append?: boolean;
  }) {
    if (params.append) {
      setLoadingMore(true);
    } else {
      setLoading(true);
    }
    setError(null);

    try {
      const sp = new URLSearchParams();
      if (params.q.trim()) sp.set("q", params.q.trim());
      if (params.visibility !== "all") sp.set("visibility", params.visibility);
      if (params.status !== "all") sp.set("status", params.status);
      if (params.cursor) sp.set("cursor", params.cursor);

      const res = await fetch(`/api/admin/rooms?${sp.toString()}`, { cache: "no-store" });
      const data = (await res.json().catch(() => ({}))) as Partial<
        PaginatedResult<AdminRoomListItem>
      > & { error?: { message?: string } };

      if (!res.ok) {
        setError(data.error?.message || "Không thể tải danh sách phòng.");
        return;
      }

      const incoming = Array.isArray(data.items) ? data.items : [];
      setItems((prev) => (params.append ? [...prev, ...incoming] : incoming));
      setNextCursor(data.nextCursor ?? null);
      setHasMore(Boolean(data.hasMore));
    } catch {
      setError("Mất kết nối khi tải danh sách phòng.");
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }

  function handleSubmitSearch(e: React.FormEvent) {
    e.preventDefault();
    void fetchRooms({ q: query, visibility, status });
  }

  function handleChangeFilter(
    nextVisibility: "all" | "public" | "private",
    nextStatus: "all" | "active" | "expired",
  ) {
    setVisibility(nextVisibility);
    setStatus(nextStatus);
    void fetchRooms({ q: query, visibility: nextVisibility, status: nextStatus });
  }

  async function handleConfirmDelete() {
    if (!confirmTarget) return;
    const target = confirmTarget;
    setDeletingId(target.id);
    setError(null);

    try {
      const res = await fetch(`/api/admin/rooms/${encodeURIComponent(target.id)}`, {
        method: "DELETE",
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(data.error?.message || "Không thể xóa phòng này.");
        return;
      }
      setItems((prev) => prev.filter((item) => item.id !== target.id));
      setConfirmTarget(null);
    } catch {
      setError("Mất kết nối khi xóa phòng.");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-xl font-bold tracking-[-0.02em]">Quản lý phòng</h1>
            <p className="text-xs text-[var(--ink-secondary)]">
              Xem tất cả phòng công khai & riêng tư; xóa phòng vi phạm sẽ xóa sạch DB + ảnh R2 và
              lưu nhật ký.
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmitSearch} className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm theo tên phòng..."
              className="min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] pl-9 pr-3 text-base sm:text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="min-h-11 rounded-xl bg-[var(--ink-primary)] px-4 text-sm font-semibold text-[var(--bg-paper)] hover:opacity-90 disabled:opacity-60"
          >
            {loading ? "Đang tìm…" : "Tìm kiếm"}
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
          {(
            [
              ["all", "Tất cả trạng thái"],
              ["active", "Đang mở 24h"],
              ["expired", "Đã hết hạn"],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => handleChangeFilter(visibility, val)}
              className={`min-h-9 rounded-full px-3 transition-colors ${
                status === val
                  ? "bg-[var(--accent-brick)] text-white"
                  : "border border-[var(--border-paper)] bg-[var(--bg-paper)] text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
              }`}
            >
              {label}
            </button>
          ))}

          <span className="mx-1 text-[var(--border-strong)]">|</span>

          {(
            [
              ["all", "Mọi chế độ"],
              ["public", "Công khai"],
              ["private", "Riêng tư"],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => handleChangeFilter(val, status)}
              className={`min-h-9 rounded-full px-3 transition-colors ${
                visibility === val
                  ? "bg-[var(--ink-primary)] text-[var(--bg-paper)]"
                  : "border border-[var(--border-paper)] bg-[var(--bg-paper)] text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
              }`}
            >
              {label}
            </button>
          ))}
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

      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--border-paper)] bg-[var(--bg-surface)] px-4 py-10 text-center text-sm text-[var(--ink-muted)]">
          Không có phòng nào khớp bộ lọc hiện tại.
        </div>
      ) : (
        <ul className="space-y-3">
          {items.map((room) => (
            <li
              key={room.id}
              className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      room.visibility === "private"
                        ? "bg-[var(--status-warning-soft)] text-[var(--status-warning)]"
                        : "bg-[var(--status-finalized-soft)] text-[var(--status-finalized)]"
                    }`}
                  >
                    {room.visibility === "private" ? (
                      <Lock className="h-3 w-3" aria-hidden="true" />
                    ) : (
                      <Globe className="h-3 w-3" aria-hidden="true" />
                    )}
                    {room.visibility === "private" ? "Riêng tư" : "Công khai"}
                  </span>

                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      room.isExpired
                        ? "bg-[var(--bg-subtle)] text-[var(--ink-muted)]"
                        : "bg-[var(--accent-brick-soft)] text-[var(--accent-brick)]"
                    }`}
                  >
                    {room.isExpired ? "Đã hết 24h" : "Đang mở"}
                  </span>

                  <span className="text-xs text-[var(--ink-muted)] tabular-nums">
                    Tạo lúc {formatVietnamDateTime(room.createdAt)}
                  </span>
                </div>

                <h2 className="truncate text-base font-bold text-[var(--ink-primary)]">
                  {room.name}
                </h2>

                {room.description && (
                  <p className="line-clamp-2 text-xs text-[var(--ink-secondary)]">
                    {room.description}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--ink-muted)]">
                  <span>
                    Chủ phòng:{" "}
                    <strong className="font-semibold text-[var(--ink-secondary)]">
                      {room.creatorName}
                    </strong>
                    {room.creatorEmail ? ` (${room.creatorEmail})` : ""}
                  </span>
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Users className="h-3.5 w-3.5" aria-hidden="true" />
                    {room.memberCount} thành viên
                  </span>
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                    {room.photoCount} ảnh
                  </span>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <Link
                  href={`/groups/${room.id}/today`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3.5 text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
                >
                  <span>Mở phòng</span>
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
                <button
                  type="button"
                  onClick={() => setConfirmTarget(room)}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] px-3.5 text-xs font-semibold text-[var(--status-danger)] hover:opacity-90"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Xóa phòng</span>
                </button>
              </div>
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
              void fetchRooms({
                q: query,
                visibility,
                status,
                cursor: nextCursor,
                append: true,
              })
            }
            className="min-h-11 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-5 text-sm font-semibold hover:bg-[var(--bg-subtle)] disabled:opacity-60"
          >
            {loadingMore ? "Đang tải thêm…" : "Tải thêm phòng"}
          </button>
        </div>
      )}

      {confirmTarget && (
        <ModalFrame
          titleId="admin-delete-room-title"
          size="md"
          onBackdropClick={() => !deletingId && setConfirmTarget(null)}
        >
          <div className="flex items-center justify-between border-b border-[var(--border-paper)] px-5 py-4">
            <h2 id="admin-delete-room-title" className="text-lg font-bold text-[var(--ink-primary)]">
              Xác nhận xóa phòng
            </h2>
            <button
              type="button"
              disabled={Boolean(deletingId)}
              onClick={() => setConfirmTarget(null)}
              aria-label="Đóng"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          <div className="p-5 space-y-4">
            <div className="flex items-start gap-3 rounded-xl border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] p-3.5 text-sm text-[var(--status-danger)]">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-semibold">
                  Bạn sắp xóa vĩnh viễn phòng &ldquo;{confirmTarget.name}&rdquo;
                </p>
                <p className="text-xs opacity-90">
                  Toàn bộ bình chọn, ảnh ({confirmTarget.photoCount} ảnh), bình luận và ảnh bìa trên
                  Cloudflare R2 sẽ bị xóa vĩnh viễn. Thao tác này sẽ được ghi vào Nhật ký quản trị.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={Boolean(deletingId)}
                onClick={() => setConfirmTarget(null)}
                className="min-h-11 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-4 text-sm font-semibold hover:bg-[var(--bg-subtle)]"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={Boolean(deletingId)}
                onClick={() => void handleConfirmDelete()}
                className="min-h-11 rounded-xl bg-[var(--status-danger)] px-4 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60"
              >
                {deletingId ? "Đang xóa…" : "Xóa vĩnh viễn"}
              </button>
            </div>
          </div>
        </ModalFrame>
      )}
    </div>
  );
}


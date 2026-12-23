"use client";

import {
  AlertTriangle,
  Camera,
  ExternalLink,
  Heart,
  Loader2,
  MessageSquare,
  Search,
  Settings2,
  Trash2,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { ModalFrame } from "@/components/ui/ModalFrame";
import { RoomBadges } from "@/components/ui/RoomBadges";
import { SelectMenu, type SelectMenuOption } from "@/components/ui/SelectMenu";
import { useBodyScrollLock } from "@/lib/client/use-body-scroll-lock";
import type { AdminRoomListItem, AdminRoomsSort } from "@/lib/data/admin";
import type { PaginatedResult } from "@/lib/domain/types";
import type { AdminRole } from "@/lib/security/admin-auth";

interface AdminRoomsClientProps {
  initialPage: PaginatedResult<AdminRoomListItem>;
  adminRole: AdminRole;
  initialStatus?: "all" | "active" | "expired";
}

const SORT_OPTIONS: SelectMenuOption[] = [
  { value: "newest", label: "Mới nhất" },
  { value: "expiring_soon", label: "Sắp hết hạn" },
  { value: "members", label: "Đông thành viên" },
  { value: "photos", label: "Nhiều ảnh nhất" },
];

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

export function AdminRoomsClient({
  initialPage,
  adminRole,
  initialStatus = "all",
}: AdminRoomsClientProps) {
  const [items, setItems] = useState<AdminRoomListItem[]>(initialPage.items);
  const [nextCursor, setNextCursor] = useState<string | null>(initialPage.nextCursor);
  const [hasMore, setHasMore] = useState<boolean>(initialPage.hasMore);

  const [query, setQuery] = useState("");
  const [visibility, setVisibility] = useState<"all" | "public" | "private">("all");
  const [status, setStatus] = useState<"all" | "active" | "expired">(initialStatus);
  const [sort, setSort] = useState<AdminRoomsSort>("newest");

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [confirmTarget, setConfirmTarget] = useState<AdminRoomListItem | null>(null);
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);
  const [purgeOpen, setPurgeOpen] = useState(false);
  const [purgeDays, setPurgeDays] = useState(7);
  const [deleting, setDeleting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const isSuperAdmin = adminRole === "super_admin";
  useBodyScrollLock(Boolean(confirmTarget) || bulkConfirmOpen || purgeOpen);

  async function fetchRooms(params: {
    q: string;
    visibility: "all" | "public" | "private";
    status: "all" | "active" | "expired";
    sort: AdminRoomsSort;
    cursor?: string | null;
    append?: boolean;
  }) {
    if (params.append) setLoadingMore(true);
    else setLoading(true);
    setError(null);

    try {
      const sp = new URLSearchParams();
      if (params.q.trim()) sp.set("q", params.q.trim());
      if (params.visibility !== "all") sp.set("visibility", params.visibility);
      if (params.status !== "all") sp.set("status", params.status);
      if (params.sort !== "newest") sp.set("sort", params.sort);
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
      if (!params.append) setSelectedIds([]);
      setNextCursor(data.nextCursor ?? null);
      setHasMore(Boolean(data.hasMore));
    } catch {
      setError("Mất kết nối khi tải danh sách phòng.");
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }

  function handleToggleSelect(id: string) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function handleToggleSelectAll() {
    if (selectedIds.length === items.length) setSelectedIds([]);
    else setSelectedIds(items.map((i) => i.id));
  }

  async function handleConfirmDelete() {
    if (!confirmTarget) return;
    const target = confirmTarget;
    setDeleting(true);
    setModalError(null);
    setNotice(null);

    try {
      const res = await fetch(`/api/admin/rooms/${encodeURIComponent(target.id)}`, {
        method: "DELETE",
      });
      const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      if (!res.ok) {
        setModalError(data.error?.message || "Không thể xóa phòng này.");
        return;
      }
      setItems((prev) => prev.filter((item) => item.id !== target.id));
      setSelectedIds((prev) => prev.filter((x) => x !== target.id));
      setConfirmTarget(null);
      setNotice(`Đã xóa phòng "${target.name}" và dọn ảnh R2.`);
    } catch {
      setModalError("Mất kết nối khi xóa phòng.");
    } finally {
      setDeleting(false);
    }
  }

  async function handleBulkDelete() {
    if (selectedIds.length === 0) return;
    setDeleting(true);
    setModalError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/rooms/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "bulk_delete", groupIds: selectedIds }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        deletedCount?: number;
        error?: { message?: string };
      };
      if (!res.ok) {
        setModalError(data.error?.message || "Không thể xóa hàng loạt phòng.");
        return;
      }
      const removed = new Set(selectedIds);
      setItems((prev) => prev.filter((item) => !removed.has(item.id)));
      setSelectedIds([]);
      setBulkConfirmOpen(false);
      setNotice(`Đã xóa ${data.deletedCount ?? removed.size} phòng đã chọn.`);
    } catch {
      setModalError("Mất kết nối khi xóa hàng loạt.");
    } finally {
      setDeleting(false);
    }
  }

  async function handlePurgeExpired() {
    setDeleting(true);
    setModalError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/rooms/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "purge_expired", olderThanDays: purgeDays }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        deletedCount?: number;
        error?: { message?: string };
      };
      if (!res.ok) {
        setModalError(data.error?.message || "Không thể dọn phòng hết hạn.");
        return;
      }
      setPurgeOpen(false);
      setNotice(
        data.deletedCount
          ? `Đã dọn ${data.deletedCount} phòng hết hạn quá ${purgeDays} ngày.`
          : `Không có phòng nào hết hạn quá ${purgeDays} ngày.`,
      );
      await fetchRooms({ q: query, visibility, status, sort });
    } catch {
      setModalError("Mất kết nối khi dọn phòng hết hạn.");
    } finally {
      setDeleting(false);
    }
  }

  const hasActiveFilters = query.trim() !== "" || visibility !== "all" || status !== "all";

  return (
    <div className="space-y-5">
      <div className="space-y-4 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold tracking-[-0.02em]">Quản lý phòng</h1>
            <p className="text-xs text-[var(--ink-secondary)]">
              Tìm theo tên, UUID, địa điểm hẹn hoặc chủ phòng. Bấm &ldquo;Quản trị&rdquo; để xem
              xuyên phòng riêng tư và điều khiển toàn bộ cài đặt.
            </p>
          </div>
          {isSuperAdmin && (
            <button
              type="button"
              onClick={() => {
                setModalError(null);
                setPurgeOpen(true);
              }}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--status-danger)]/35 bg-[var(--status-danger-soft)] px-3.5 text-xs font-semibold text-[var(--status-danger)] hover:opacity-90"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Dọn phòng hết hạn</span>
            </button>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void fetchRooms({ q: query, visibility, status, sort });
          }}
          className="flex flex-col gap-2 sm:flex-row"
        >
          <div className="relative flex-1">
            <label htmlFor="admin-rooms-search" className="sr-only">
              Tìm kiếm phòng
            </label>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]"
              aria-hidden="true"
            />
            <input
              id="admin-rooms-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tên phòng, UUID, địa điểm hoặc tên/email chủ phòng..."
              className={`min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] pl-9 text-base sm:text-sm ${
                query.length > 0 ? "pr-11" : "pr-3"
              }`}
            />
            {query.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  void fetchRooms({ q: "", visibility, status, sort });
                }}
                aria-label="Xóa từ khóa tìm kiếm"
                className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
          <div className="w-full sm:w-44">
            <SelectMenu
              ariaLabel="Sắp xếp danh sách phòng"
              value={sort}
              options={SORT_OPTIONS}
              menuAlign="right"
              onChange={(val) => {
                const nextSort = val as AdminRoomsSort;
                setSort(nextSort);
                void fetchRooms({ q: query, visibility, status, sort: nextSort });
              }}
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-[var(--ink-primary)] px-4 text-sm font-semibold text-[var(--bg-paper)] hover:opacity-90 disabled:opacity-60"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            <span>Tìm kiếm</span>
          </button>
        </form>

        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <div role="group" aria-label="Lọc theo trạng thái" className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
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
                  aria-pressed={status === val}
                  onClick={() => {
                    setStatus(val);
                    void fetchRooms({ q: query, visibility, status: val, sort });
                  }}
                  className={`min-h-9 rounded-full px-3 transition-colors ${
                    status === val
                      ? "bg-[var(--accent-brick-solid)] text-white"
                      : "border border-[var(--border-paper)] bg-[var(--bg-paper)] text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <span className="hidden h-5 w-px bg-[var(--border-paper)] sm:block" aria-hidden="true" />

            <div role="group" aria-label="Lọc theo chế độ phòng" className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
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
                  aria-pressed={visibility === val}
                  onClick={() => {
                    setVisibility(val);
                    void fetchRooms({ q: query, visibility: val, status, sort });
                  }}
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

          {items.length > 0 && (
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-[var(--ink-secondary)]">
              <input
                type="checkbox"
                checked={selectedIds.length === items.length && items.length > 0}
                onChange={handleToggleSelectAll}
                className="h-4 w-4 accent-[var(--accent-brick)]"
              />
              <span>Chọn tất cả ({items.length})</span>
            </label>
          )}
        </div>
      </div>

      {selectedIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--accent-brick)]/30 bg-[var(--accent-brick-soft)] px-4 py-3 text-sm">
          <span className="font-semibold text-[var(--ink-primary)]">
            Đã chọn {selectedIds.length} phòng
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="min-h-9 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-semibold"
            >
              Bỏ chọn
            </button>
            <button
              type="button"
              onClick={() => {
                setModalError(null);
                setBulkConfirmOpen(true);
              }}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-[var(--status-danger-solid)] px-3.5 text-xs font-semibold text-white hover:bg-[var(--status-danger-solid-hover)]"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Xóa {selectedIds.length} phòng</span>
            </button>
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] px-4 py-3 text-sm text-[var(--status-danger)]"
        >
          {error}
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="fixed bottom-20 left-4 right-4 z-40 mx-auto flex max-w-lg items-center justify-between gap-2.5 rounded-xl border border-[var(--status-finalized)]/35 bg-[var(--status-finalized-soft)] px-4 py-3 text-sm text-[var(--status-finalized)] shadow-lg md:bottom-6"
        >
          <span className="break-words">{notice}</span>
          <button
            type="button"
            aria-label="Đóng thông báo"
            onClick={() => setNotice(null)}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg hover:bg-black/10"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {items.length === 0 ? (
        <div className="space-y-3 rounded-2xl border border-dashed border-[var(--border-paper)] bg-[var(--bg-surface)] px-4 py-10 text-center text-sm text-[var(--ink-muted)]">
          <p>Không có phòng nào khớp bộ lọc hiện tại.</p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setVisibility("all");
                setStatus("all");
                setSort("newest");
                void fetchRooms({ q: "", visibility: "all", status: "all", sort: "newest" });
              }}
              className="inline-flex min-h-10 items-center rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-4 text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
            >
              Đặt lại bộ lọc
            </button>
          )}
        </div>
      ) : (
        <ul className={`space-y-3 transition-opacity ${loading ? "opacity-60" : "opacity-100"}`}>
          {items.map((room) => {
            const selected = selectedIds.includes(room.id);
            return (
              <li
                key={room.id}
                className={`flex flex-col gap-3 rounded-2xl border bg-[var(--bg-surface)] p-4 sm:flex-row sm:items-center sm:justify-between ${
                  selected ? "border-[var(--accent-brick)]" : "border-[var(--border-paper)]"
                }`}
              >
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <input
                    type="checkbox"
                    aria-label={`Chọn phòng ${room.name}`}
                    checked={selected}
                    onChange={() => handleToggleSelect(room.id)}
                    className="mt-1 h-4 w-4 shrink-0 accent-[var(--accent-brick)]"
                  />

                  {room.coverImageUrl && (
                    <img
                      src={room.coverImageUrl}
                      alt=""
                      className="hidden h-16 w-20 shrink-0 rounded-xl border border-[var(--border-paper)] object-cover sm:block"
                    />
                  )}

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <RoomBadges visibility={room.visibility} />
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          room.isExpired
                            ? "bg-[var(--bg-subtle)] text-[var(--ink-secondary)]"
                            : "bg-[var(--accent-brick-soft)] text-[var(--accent-brick)]"
                        }`}
                      >
                        {room.isExpired ? "Đã hết 24h" : "Đang mở"}
                      </span>
                      <span className="text-xs tabular-nums text-[var(--ink-muted)]">
                        {formatVietnamDateTime(room.createdAt)}
                      </span>
                    </div>

                    <Link
                      href={`/admin/rooms/${room.id}`}
                      className="block break-words text-base font-bold text-[var(--ink-primary)] hover:text-[var(--accent-brick)]"
                    >
                      {room.name}
                    </Link>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--ink-muted)]">
                      <span className="break-all">
                        Chủ:{" "}
                        <strong className="font-semibold text-[var(--ink-secondary)]">
                          {room.creatorName}
                        </strong>
                        {room.creatorEmail ? ` (${room.creatorEmail})` : ""}
                      </span>
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Users className="h-3.5 w-3.5" aria-hidden="true" />
                        {room.memberCount}
                      </span>
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                        {room.photoCount}
                      </span>
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Heart className="h-3.5 w-3.5" aria-hidden="true" />
                        {room.likeCount}
                      </span>
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                        {room.commentCount}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <Link
                    href={`/admin/rooms/${room.id}`}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--ink-primary)] px-3.5 text-xs font-semibold text-[var(--bg-paper)] hover:opacity-90"
                  >
                    <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Quản trị</span>
                  </Link>
                  <Link
                    href={`/groups/${room.id}/today`}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Mở giao diện người dùng"
                    aria-label={`Mở giao diện người dùng phòng ${room.name}`}
                    className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                  <button
                    type="button"
                    aria-label={`Xóa phòng ${room.name}`}
                    onClick={() => {
                      setModalError(null);
                      setConfirmTarget(room);
                    }}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] px-3 text-xs font-semibold text-[var(--status-danger)] hover:bg-[var(--status-danger)]/15"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Xóa</span>
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {hasMore && sort === "newest" && (
        <div className="text-center">
          <button
            type="button"
            disabled={loadingMore}
            onClick={() =>
              void fetchRooms({
                q: query,
                visibility,
                status,
                sort,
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

      {/* Single Delete Modal */}
      {confirmTarget && (
        <ModalFrame
          titleId="admin-delete-room-title"
          size="md"
          onClose={() => setConfirmTarget(null)}
          disableDismiss={deleting}
        >
          <div className="flex shrink-0 items-center justify-between border-b border-[var(--border-paper)] px-5 py-4">
            <h2 id="admin-delete-room-title" className="text-lg font-bold">
              Xác nhận xóa phòng
            </h2>
            <button
              type="button"
              disabled={deleting}
              onClick={() => setConfirmTarget(null)}
              aria-label="Đóng"
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
            <div className="flex items-start gap-3 rounded-xl border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] p-3.5 text-sm text-[var(--status-danger)]">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <p className="break-words">
                Xóa vĩnh viễn phòng <strong>&ldquo;{confirmTarget.name}&rdquo;</strong> cùng toàn
                bộ bình chọn, {confirmTarget.photoCount} ảnh, bình luận và ảnh bìa trên R2.
              </p>
            </div>
            {modalError && (
              <p role="alert" className="text-xs font-medium text-[var(--status-danger)]">
                {modalError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmTarget(null)}
                className="min-h-11 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-4 text-sm font-semibold"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[var(--status-danger-solid)] px-4 text-sm font-semibold text-white hover:bg-[var(--status-danger-solid-hover)] disabled:opacity-60"
              >
                {deleting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                <span>{deleting ? "Đang xóa…" : "Xóa vĩnh viễn"}</span>
              </button>
            </div>
          </div>
        </ModalFrame>
      )}

      {/* Bulk Delete Modal */}
      {bulkConfirmOpen && (
        <ModalFrame
          titleId="admin-bulk-delete-title"
          size="md"
          onClose={() => setBulkConfirmOpen(false)}
          disableDismiss={deleting}
        >
          <div className="flex shrink-0 items-center justify-between border-b border-[var(--border-paper)] px-5 py-4">
            <h2 id="admin-bulk-delete-title" className="text-lg font-bold">
              Xóa {selectedIds.length} phòng đã chọn
            </h2>
            <button
              type="button"
              disabled={deleting}
              onClick={() => setBulkConfirmOpen(false)}
              aria-label="Đóng"
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          <div className="space-y-4 p-5">
            <p className="text-sm text-[var(--ink-secondary)]">
              Toàn bộ dữ liệu DB và ảnh R2 của {selectedIds.length} phòng sẽ bị xóa vĩnh viễn.
            </p>
            {modalError && (
              <p role="alert" className="text-xs font-medium text-[var(--status-danger)]">
                {modalError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setBulkConfirmOpen(false)}
                className="min-h-11 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-4 text-sm font-semibold"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleBulkDelete()}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[var(--status-danger-solid)] px-4 text-sm font-semibold text-white hover:bg-[var(--status-danger-solid-hover)] disabled:opacity-60"
              >
                {deleting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                <span>{deleting ? "Đang xóa…" : "Xác nhận xóa"}</span>
              </button>
            </div>
          </div>
        </ModalFrame>
      )}

      {/* Purge Expired Modal */}
      {purgeOpen && (
        <ModalFrame
          titleId="admin-purge-rooms-title"
          size="md"
          onClose={() => setPurgeOpen(false)}
          disableDismiss={deleting}
        >
          <div className="flex shrink-0 items-center justify-between border-b border-[var(--border-paper)] px-5 py-4">
            <h2 id="admin-purge-rooms-title" className="text-lg font-bold">
              Dọn phòng đã hết hạn
            </h2>
            <button
              type="button"
              disabled={deleting}
              onClick={() => setPurgeOpen(false)}
              aria-label="Đóng"
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          <div className="space-y-4 p-5 text-sm">
            <label className="block space-y-1.5">
              <span className="font-semibold">Xóa các phòng đã hết hạn quá (ngày):</span>
              <input
                type="number"
                min={1}
                max={365}
                value={purgeDays}
                onChange={(e) => setPurgeDays(Number(e.target.value) || 7)}
                className="min-h-11 w-32 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3 tabular-nums"
              />
            </label>
            <p className="text-xs text-[var(--ink-secondary)]">
              Chỉ xóa tối đa 100 phòng mỗi lượt (kèm ảnh bìa &amp; ảnh bài đăng trên Cloudflare R2).
            </p>
            {modalError && (
              <p role="alert" className="text-xs font-medium text-[var(--status-danger)]">
                {modalError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setPurgeOpen(false)}
                className="min-h-11 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-4 text-sm font-semibold"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handlePurgeExpired()}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[var(--status-danger-solid)] px-4 text-sm font-semibold text-white hover:bg-[var(--status-danger-solid-hover)] disabled:opacity-60"
              >
                {deleting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                <span>{deleting ? "Đang dọn…" : "Dọn ngay"}</span>
              </button>
            </div>
          </div>
        </ModalFrame>
      )}
    </div>
  );
}

"use client";

import {
  AlertTriangle,
  Ban,
  Camera,
  Check,
  Copy,
  KeyRound,
  Loader2,
  LogOut,
  MailCheck,
  MessageSquare,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserCog,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { ModalFrame } from "@/components/ui/ModalFrame";
import { mergeUniqueById } from "@/lib/client/pagination";
import { useAbortableRequest } from "@/lib/client/use-abortable-request";
import { SelectMenu, type SelectMenuOption } from "@/components/ui/SelectMenu";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { useBodyScrollLock } from "@/lib/client/use-body-scroll-lock";
import type {
  AdminUserDetailDto,
  AdminUserListItem,
  AdminUsersPageResult,
} from "@/lib/data/admin";
import type { AdminRole } from "@/lib/security/admin-auth";

const BAN_DURATION_OPTIONS: SelectMenuOption[] = [
  { value: "1", label: "1 giờ" },
  { value: "24", label: "24 giờ" },
  { value: "168", label: "7 ngày" },
  { value: "720", label: "30 ngày" },
];

function formatVnDateTime(iso: string | null): string {
  if (!iso) return "—";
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

type UserStatusFilter = "all" | "active" | "banned" | "admin" | "deleted";

export function AdminUsersClient({
  initialPage,
  adminRole,
  currentAdminId,
  initialQuery = "",
  initialStatus = "all",
}: {
  initialPage: AdminUsersPageResult;
  adminRole: AdminRole;
  currentAdminId: string;
  initialQuery?: string;
  initialStatus?: UserStatusFilter;
}) {
  const [items, setItems] = useState<AdminUserListItem[]>(initialPage.items);
  const [nextCursor, setNextCursor] = useState<string | null>(initialPage.nextCursor);
  const [hasMore, setHasMore] = useState<boolean>(initialPage.hasMore);
  const [banColumnsReady, setBanColumnsReady] = useState<boolean>(initialPage.banColumnsReady);

  const [query, setQuery] = useState(initialQuery);
  const [provider, setProvider] = useState<"all" | "email" | "google">("all");
  const [status, setStatus] = useState<UserStatusFilter>(initialStatus);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [selectedDetail, setSelectedDetail] = useState<AdminUserDetailDto | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [modalBusy, setModalBusy] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [modalMessage, setModalMessage] = useState<string | null>(null);
  const [recoveryLink, setRecoveryLink] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const [nameDraft, setNameDraft] = useState("");
  const [banHours, setBanHours] = useState<number>(24);
  const [banPermanent, setBanPermanent] = useState(false);
  const [banReason, setBanReason] = useState("");
  const [deleteConfirmMode, setDeleteConfirmMode] = useState<"soft" | "hard" | null>(null);
  const [deleteOwnedRooms, setDeleteOwnedRooms] = useState(false);
  const [restoreOwnedRooms, setRestoreOwnedRooms] = useState(false);

  const isSuperAdmin = adminRole === "super_admin";
  const usersReq = useAbortableRequest();
  useBodyScrollLock(Boolean(selectedDetail) || loadingDetail);

  async function fetchUsers(params: {
    q: string;
    provider: "all" | "email" | "google";
    status: UserStatusFilter;
    cursor?: string | null;
    append?: boolean;
  }) {
    const reqState = usersReq.begin();
    if (params.append) setLoadingMore(true);
    else setLoading(true);
    setError(null);
    try {
      const sp = new URLSearchParams();
      if (params.q.trim()) sp.set("q", params.q.trim());
      if (params.provider !== "all") sp.set("provider", params.provider);
      if (params.status !== "all") sp.set("status", params.status);
      if (params.cursor) sp.set("cursor", params.cursor);

      const res = await fetch(`/api/admin/users?${sp.toString()}`, {
        cache: "no-store",
        signal: reqState.signal,
      });
      const data = (await res.json().catch(() => ({}))) as Partial<AdminUsersPageResult> & {
        error?: { message?: string };
      };
      if (!reqState.isLatest()) return;
      if (!res.ok) {
        setError(data.error?.message || "Không thể tải danh sách người dùng.");
        return;
      }
      const incoming = Array.isArray(data.items) ? data.items : [];
      setItems((prev) =>
        params.append ? mergeUniqueById(prev, incoming, (u) => u.id) : incoming,
      );
      setNextCursor(data.nextCursor ?? null);
      setHasMore(Boolean(data.hasMore));
      if (typeof data.banColumnsReady === "boolean") setBanColumnsReady(data.banColumnsReady);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (reqState.isLatest()) {
        setError("Mất kết nối khi tải danh sách người dùng.");
      }
    } finally {
      reqState.finish();
      if (reqState.isLatest()) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }

  function syncListItem(detail: AdminUserDetailDto) {
    setSelectedDetail(detail);
    setNameDraft(detail.user.displayName);
    setItems((prev) =>
      prev.map((u) =>
        u.id === detail.user.id
          ? {
              ...u,
              displayName: detail.user.displayName,
              avatarUrl: detail.user.avatarUrl,
              hasCustomAvatar: detail.user.hasCustomAvatar,
              isBanned: detail.user.isBanned,
              bannedUntil: detail.user.bannedUntil,
              banReason: detail.user.banReason,
              isDeleted: detail.user.isDeleted,
              deletedAt: detail.user.deletedAt,
            }
          : u,
      ),
    );
  }

  async function openUserDetail(userId: string) {
    setLoadingDetail(true);
    setModalError(null);
    setModalMessage(null);
    setRecoveryLink(null);
    setCopiedLink(false);
    setDeleteConfirmMode(null);
    setDeleteOwnedRooms(false);
    setRestoreOwnedRooms(false);
    setBanReason("");
    setBanPermanent(false);
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
        cache: "no-store",
      });
      const data = (await res.json().catch(() => ({}))) as AdminUserDetailDto & {
        error?: { message?: string };
      };
      if (!res.ok || !data.user) {
        setError(data.error?.message || "Không thể tải chi tiết người dùng.");
        return;
      }
      setSelectedDetail(data);
      setNameDraft(data.user.displayName);
    } catch {
      setError("Mất kết nối khi mở hồ sơ người dùng.");
    } finally {
      setLoadingDetail(false);
    }
  }

  async function mutateUser(
    busyKey: string,
    payload: Record<string, unknown>,
    successMsg?: string,
  ) {
    if (!selectedDetail) return;
    setModalBusy(busyKey);
    setModalError(null);
    setModalMessage(null);
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(selectedDetail.user.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as {
        detail?: AdminUserDetailDto;
        message?: string;
        recoveryLink?: string;
        error?: { message?: string };
      };
      if (!res.ok) {
        setModalError(data.error?.message || "Không thể cập nhật người dùng.");
        return;
      }
      if (data.detail) syncListItem(data.detail);
      if (data.recoveryLink) setRecoveryLink(data.recoveryLink);
      if (data.message || successMsg) setModalMessage(data.message || successMsg || "");
    } catch {
      setModalError("Mất kết nối khi thực hiện thao tác.");
    } finally {
      setModalBusy(null);
    }
  }

  async function handleDeleteUser(permanent: boolean) {
    if (!selectedDetail) return;
    setModalBusy("delete_user");
    setModalError(null);
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(selectedDetail.user.id)}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deleteOwnedRooms, permanent }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      if (!res.ok) {
        setModalError(data.error?.message || "Không thể xóa tài khoản.");
        return;
      }
      const removedName = selectedDetail.user.displayName;
      setItems((prev) => prev.filter((u) => u.id !== selectedDetail.user.id));
      setSelectedDetail(null);
      setNotice(
        permanent
          ? `Đã xóa vĩnh viễn tài khoản "${removedName}".`
          : `Đã đưa tài khoản "${removedName}" vào thùng rác.`,
      );
    } catch {
      setModalError("Mất kết nối khi xóa tài khoản.");
    } finally {
      setModalBusy(null);
    }
  }

  async function handleRestoreUser() {
    if (!selectedDetail) return;
    setModalBusy("restore_user");
    setModalError(null);
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(selectedDetail.user.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "restore", restoreOwnedRooms }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        detail?: AdminUserDetailDto;
        error?: { message?: string };
      };
      if (!res.ok) {
        setModalError(data.error?.message || "Không thể khôi phục tài khoản.");
        return;
      }
      const restoredName = selectedDetail.user.displayName;
      if (status === "deleted") {
        setItems((prev) => prev.filter((u) => u.id !== selectedDetail.user.id));
        setSelectedDetail(null);
      } else if (data.detail) {
        syncListItem(data.detail);
      }
      setNotice(`Đã khôi phục tài khoản "${restoredName}".`);
    } catch {
      setModalError("Mất kết nối khi khôi phục tài khoản.");
    } finally {
      setModalBusy(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="space-y-4 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-4 sm:p-5">
        <div>
          <h1 className="text-xl font-bold tracking-[-0.02em]">Quản lý người dùng</h1>
          <p className="text-xs text-[var(--ink-secondary)]">
            Xem hoạt động, khóa/mở khóa tức thì, đổi tên/gỡ avatar vi phạm và hỗ trợ tài khoản.
          </p>
        </div>

        {!banColumnsReady && (
          <div className="flex items-start gap-2 rounded-xl border border-[var(--status-warning)]/30 bg-[var(--status-warning-soft)] px-3.5 py-2.5 text-xs text-[var(--status-warning)]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              Chưa chạy <code>0017_admin_full_control_and_system_settings.sql</code> trên Supabase —
              khóa tức thì qua DB và lọc &ldquo;Đang khóa&rdquo; sẽ bật đầy đủ sau khi chạy migration.
            </span>
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void fetchUsers({ q: query, provider, status });
          }}
          className="flex flex-col gap-2 sm:flex-row"
        >
          <div className="relative flex-1">
            <label htmlFor="admin-users-search" className="sr-only">
              Tìm người dùng
            </label>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]"
              aria-hidden="true"
            />
            <input
              id="admin-users-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm theo tên, email hoặc UUID..."
              className="min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] pl-9 pr-3 text-base sm:text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-[var(--ink-primary)] px-4 text-sm font-semibold text-[var(--bg-paper)] disabled:opacity-60"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            <span>Tìm kiếm</span>
          </button>
        </form>

        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="flex flex-wrap gap-1.5 text-xs font-semibold">
            {(
              [
                ["all", "Tất cả"],
                ["active", "Hoạt động"],
                ["banned", "Đang khóa"],
                ["admin", "Admin"],
                ["deleted", "Đã xóa (Thùng rác)"],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                aria-pressed={status === val}
                onClick={() => {
                  setStatus(val);
                  void fetchUsers({ q: query, provider, status: val });
                }}
                className={`min-h-9 rounded-full px-3 ${
                  status === val
                    ? val === "deleted"
                      ? "bg-[var(--status-danger-solid)] text-white"
                      : "bg-[var(--accent-brick-solid)] text-white"
                    : "border border-[var(--border-paper)] bg-[var(--bg-paper)] text-[var(--ink-secondary)]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <span className="hidden h-5 w-px bg-[var(--border-paper)] sm:block" aria-hidden="true" />

          <div className="flex flex-wrap gap-1.5 text-xs font-semibold">
            {(
              [
                ["all", "Mọi nguồn"],
                ["email", "Email"],
                ["google", "Google"],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                aria-pressed={provider === val}
                onClick={() => {
                  setProvider(val);
                  void fetchUsers({ q: query, provider: val, status });
                }}
                className={`min-h-9 rounded-full px-3 ${
                  provider === val
                    ? "bg-[var(--ink-primary)] text-[var(--bg-paper)]"
                    : "border border-[var(--border-paper)] bg-[var(--bg-paper)] text-[var(--ink-secondary)]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] px-4 py-3 text-sm text-[var(--status-danger)]"
        >
          {error}
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="fixed bottom-20 left-4 right-4 z-40 mx-auto flex max-w-lg items-center justify-between gap-2.5 rounded-xl border border-[var(--status-finalized)]/35 bg-[var(--status-finalized-soft)] px-4 py-3 text-sm text-[var(--status-finalized)] shadow-lg md:bottom-6"
        >
          <span>{notice}</span>
          <button
            type="button"
            aria-label="Đóng thông báo"
            onClick={() => setNotice(null)}
            className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-black/10"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--border-paper)] bg-[var(--bg-surface)] px-4 py-10 text-center text-sm text-[var(--ink-muted)]">
          Không tìm thấy người dùng nào khớp bộ lọc.
        </div>
      ) : (
        <ul className="space-y-2.5">
          {items.map((u) => (
            <li
              key={u.id}
              className="flex flex-col gap-3 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex min-w-0 items-center gap-3">
                <UserAvatar name={u.displayName} avatarUrl={u.avatarUrl} size="md" />
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-sm font-bold text-[var(--ink-primary)]">
                      {u.displayName}
                    </span>
                    <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[10px] font-semibold text-[var(--ink-secondary)]">
                      {u.authProvider === "google" ? "Google" : "Email"}
                    </span>
                    {u.isAdmin && (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--status-finalized-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--status-finalized)]">
                        <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                        {u.adminRole === "super_admin" ? "Super Admin" : "Admin"}
                      </span>
                    )}
                    {u.isDeleted ? (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--status-danger-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--status-danger)]">
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                        Đã xóa mềm
                      </span>
                    ) : u.isBanned ? (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--status-danger-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--status-danger)]">
                        <Ban className="h-3 w-3" aria-hidden="true" />
                        Đang khóa
                      </span>
                    ) : null}
                  </div>
                  <p className="truncate text-xs text-[var(--ink-secondary)]">
                    {u.email || u.id}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] tabular-nums text-[var(--ink-muted)]">
                    <span className="inline-flex items-center gap-1">
                      <Users className="h-3 w-3" aria-hidden="true" />
                      {u.roomsCreatedCount} tạo · {u.roomsJoinedCount} tham gia
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Camera className="h-3 w-3" aria-hidden="true" />
                      {u.photoCount} ảnh
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <MessageSquare className="h-3 w-3" aria-hidden="true" />
                      {u.commentCount} bình luận
                    </span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => void openUserDetail(u.id)}
                className="inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3.5 text-xs font-semibold hover:bg-[var(--bg-subtle)]"
              >
                <UserCog className="h-4 w-4" aria-hidden="true" />
                <span>Chi tiết &amp; Điều khiển</span>
              </button>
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
              void fetchUsers({ q: query, provider, status, cursor: nextCursor, append: true })
            }
            className="min-h-11 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-5 text-sm font-semibold hover:bg-[var(--bg-subtle)] disabled:opacity-60"
          >
            {loadingMore ? "Đang tải thêm…" : "Tải thêm người dùng"}
          </button>
        </div>
      )}

      {loadingDetail && (
        <div
          role="status"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
        >
          <div className="inline-flex items-center gap-2 rounded-2xl bg-[var(--bg-surface)] px-5 py-3 text-sm font-semibold shadow-lg">
            <Loader2 className="h-4 w-4 animate-spin text-[var(--accent-brick)]" aria-hidden="true" />
            <span>Đang tải hồ sơ người dùng…</span>
          </div>
        </div>
      )}

      {selectedDetail && (
        <ModalFrame
          titleId="admin-user-detail-title"
          size="lg"
          onClose={() => setSelectedDetail(null)}
          disableDismiss={Boolean(modalBusy)}
        >
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-paper)] px-5 py-4">
            <div className="flex min-w-0 items-center gap-3">
              <UserAvatar
                name={selectedDetail.user.displayName}
                avatarUrl={selectedDetail.user.avatarUrl}
                size="md"
              />
              <div className="min-w-0">
                <h2 id="admin-user-detail-title" className="truncate text-base font-bold">
                  {selectedDetail.user.displayName}
                </h2>
                <p className="truncate text-xs text-[var(--ink-muted)]">
                  {selectedDetail.user.email || selectedDetail.user.id}
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={Boolean(modalBusy)}
              onClick={() => setSelectedDetail(null)}
              aria-label="Đóng"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>

          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5 text-sm">
            {modalError && (
              <div
                role="alert"
                className="rounded-xl border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--status-danger)]"
              >
                {modalError}
              </div>
            )}
            {modalMessage && (
              <div
                role="status"
                className="rounded-xl border border-[var(--status-finalized)]/30 bg-[var(--status-finalized-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--status-finalized)]"
              >
                {modalMessage}
              </div>
            )}
            {recoveryLink && (
              <div className="space-y-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] p-3 text-xs">
                <p className="font-semibold">Link đặt lại mật khẩu (chỉ hiển thị 1 lần):</p>
                <div className="flex items-center gap-2">
                  <code className="min-w-0 flex-1 truncate">{recoveryLink}</code>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(recoveryLink);
                      setCopiedLink(true);
                      setTimeout(() => setCopiedLink(false), 2000);
                    }}
                    className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-lg bg-[var(--ink-primary)] px-2.5 font-semibold text-[var(--bg-paper)]"
                  >
                    {copiedLink ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copiedLink ? "Đã chép" : "Sao chép"}</span>
                  </button>
                </div>
              </div>
            )}

            <dl className="grid grid-cols-2 gap-2.5 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] p-3 text-xs sm:grid-cols-4">
              <div>
                <dt className="text-[var(--ink-muted)]">Tham gia</dt>
                <dd className="font-semibold tabular-nums">
                  {formatVnDateTime(selectedDetail.user.createdAt)}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--ink-muted)]">Đăng nhập cuối</dt>
                <dd className="font-semibold tabular-nums">
                  {formatVnDateTime(selectedDetail.user.lastSignInAt)}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--ink-muted)]">Xác minh Email</dt>
                <dd className="font-semibold">
                  {selectedDetail.user.emailConfirmedAt ? "Đã xác minh" : "Chưa xác minh"}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--ink-muted)]">UUID</dt>
                <dd className="truncate font-mono text-[11px]">{selectedDetail.user.id}</dd>
              </div>
            </dl>

            {/* Profile Edit */}
            <section className="space-y-2.5 rounded-xl border border-[var(--border-paper)] p-3.5">
              <h3 className="text-xs font-bold text-[var(--ink-secondary)]">
                Chỉnh sửa hồ sơ cưỡng bức
              </h3>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void mutateUser(
                    "profile",
                    { action: "update_profile", displayName: nameDraft.trim() },
                    "Đã đổi tên hiển thị.",
                  );
                }}
                className="flex flex-wrap gap-2"
              >
                <input
                  type="text"
                  maxLength={50}
                  required
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  className="min-h-10 min-w-0 flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3 text-xs"
                />
                <button
                  type="submit"
                  disabled={Boolean(modalBusy)}
                  className="min-h-10 rounded-xl bg-[var(--ink-primary)] px-3.5 text-xs font-semibold text-[var(--bg-paper)]"
                >
                  Lưu tên
                </button>
                {selectedDetail.user.avatarUrl && (
                  <button
                    type="button"
                    disabled={Boolean(modalBusy)}
                    onClick={() =>
                      void mutateUser(
                        "avatar",
                        { action: "update_profile", removeAvatar: true },
                        "Đã gỡ avatar và xóa file R2.",
                      )
                    }
                    className="min-h-10 rounded-xl border border-[var(--status-danger)]/35 bg-[var(--status-danger-soft)] px-3 text-xs font-semibold text-[var(--status-danger)]"
                  >
                    Gỡ avatar
                  </button>
                )}
              </form>
            </section>

            {/* Ban / Unban (ẩn với tài khoản đang trong thùng rác để tránh nhầm lẫn với Khôi phục) */}
            {selectedDetail.user.id !== currentAdminId &&
              !selectedDetail.user.isAdmin &&
              !selectedDetail.user.isDeleted && (
              <section className="space-y-2.5 rounded-xl border border-[var(--border-paper)] p-3.5">
                <h3 className="text-xs font-bold text-[var(--ink-secondary)]">
                  Khóa / Mở khóa tài khoản
                </h3>
                {selectedDetail.user.isBanned ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--status-danger-soft)] p-3 text-xs text-[var(--status-danger)]">
                    <div>
                      <p className="font-semibold">
                        Đang bị khóa đến {formatVnDateTime(selectedDetail.user.bannedUntil)}
                      </p>
                      {selectedDetail.user.banReason && <p>Lý do: {selectedDetail.user.banReason}</p>}
                    </div>
                    <button
                      type="button"
                      disabled={Boolean(modalBusy)}
                      onClick={() =>
                        void mutateUser("unban", { action: "unban" }, "Đã mở khóa tài khoản.")
                      }
                      className="inline-flex min-h-9 items-center gap-1 rounded-xl bg-[var(--status-finalized-solid)] px-3 text-xs font-semibold text-white"
                    >
                      <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Mở khóa</span>
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2.5 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="w-36">
                        <SelectMenu
                          ariaLabel="Thời hạn khóa tài khoản"
                          value={String(banHours)}
                          options={BAN_DURATION_OPTIONS}
                          disabled={banPermanent}
                          onChange={(val) => setBanHours(Number(val))}
                        />
                      </div>
                      <label className="inline-flex cursor-pointer items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={banPermanent}
                          onChange={(e) => setBanPermanent(e.target.checked)}
                          className="h-4 w-4 accent-[var(--accent-brick)]"
                        />
                        <span>Khóa vĩnh viễn</span>
                      </label>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <input
                        type="text"
                        maxLength={240}
                        value={banReason}
                        onChange={(e) => setBanReason(e.target.value)}
                        placeholder="Lý do khóa (tùy chọn)..."
                        className="min-h-10 min-w-0 flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3"
                      />
                      <button
                        type="button"
                        disabled={Boolean(modalBusy)}
                        onClick={() =>
                          void mutateUser(
                            "ban",
                            {
                              action: "ban",
                              permanent: banPermanent,
                              durationHours: banPermanent ? null : banHours,
                              reason: banReason.trim() || null,
                            },
                            "Đã khóa tài khoản tức thì.",
                          )
                        }
                        className="inline-flex min-h-10 items-center gap-1 rounded-xl bg-[var(--status-danger-solid)] px-3.5 font-semibold text-white"
                      >
                        <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Khóa tài khoản</span>
                      </button>
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* Auth Support Tools */}
            <section className="space-y-2.5 rounded-xl border border-[var(--border-paper)] p-3.5">
              <h3 className="text-xs font-bold text-[var(--ink-secondary)]">Công cụ xác thực</h3>
              <div className="flex flex-wrap gap-2">
                {!selectedDetail.user.emailConfirmedAt && (
                  <button
                    type="button"
                    disabled={Boolean(modalBusy)}
                    onClick={() => void mutateUser("verify", { action: "verify_email" })}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3 text-xs font-semibold"
                  >
                    <MailCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Xác minh email thủ công</span>
                  </button>
                )}
                {selectedDetail.user.authProvider === "email" && (
                  <button
                    type="button"
                    disabled={Boolean(modalBusy)}
                    onClick={() => void mutateUser("reset", { action: "generate_reset_link" })}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3 text-xs font-semibold"
                  >
                    <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Tạo link đặt lại mật khẩu</span>
                  </button>
                )}
                {selectedDetail.user.id !== currentAdminId && !selectedDetail.user.isAdmin && (
                  <button
                    type="button"
                    disabled={Boolean(modalBusy)}
                    onClick={() => void mutateUser("signout", { action: "signout_all" })}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3 text-xs font-semibold"
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Vô hiệu phiên đăng nhập</span>
                  </button>
                )}
              </div>
            </section>

            {/* Activity Summary */}
            <section className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-[var(--ink-secondary)]">
                  Phòng đang sở hữu ({selectedDetail.ownedRooms.length})
                </h3>
                <div className="flex flex-wrap gap-2 text-xs font-semibold">
                  <Link
                    href={`/admin/moderation?tab=photos&userId=${encodeURIComponent(selectedDetail.user.id)}`}
                    onClick={() => setSelectedDetail(null)}
                    className="text-[var(--accent-brick)] hover:underline"
                  >
                    Xem ảnh người này →
                  </Link>
                  <Link
                    href={`/admin/moderation?tab=comments&userId=${encodeURIComponent(selectedDetail.user.id)}`}
                    onClick={() => setSelectedDetail(null)}
                    className="text-[var(--accent-brick)] hover:underline"
                  >
                    Xem bình luận →
                  </Link>
                </div>
              </div>
              {selectedDetail.ownedRooms.length === 0 ? (
                <p className="text-xs text-[var(--ink-muted)]">Chưa tạo phòng nào.</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {selectedDetail.ownedRooms.map((r) => (
                    <Link
                      key={r.id}
                      href={`/admin/rooms/${r.id}`}
                      onClick={() => setSelectedDetail(null)}
                      className="rounded-lg border border-[var(--border-paper)] bg-[var(--bg-paper)] px-2.5 py-1 text-xs font-semibold hover:border-[var(--border-strong)]"
                    >
                      {r.name}
                    </Link>
                  ))}
                </div>
              )}
            </section>

            {/* Soft Delete / Restore / Hard Delete */}
            {selectedDetail.user.id !== currentAdminId && !selectedDetail.user.isAdmin && (
              <section className="space-y-2.5 rounded-xl border border-[var(--status-danger)]/35 bg-[var(--status-danger-soft)] p-3.5">
                {selectedDetail.user.isDeleted ? (
                  <div className="space-y-2.5 text-xs">
                    <div className="text-[var(--status-danger)]">
                      <p className="font-bold">Tài khoản đang nằm trong thùng rác (đã xóa mềm)</p>
                      <p>
                        Đã khóa đăng nhập và ẩn tên trên app
                        {selectedDetail.user.deletedAt
                          ? ` · Xóa lúc ${formatVnDateTime(selectedDetail.user.deletedAt)}`
                          : ""}
                        .
                      </p>
                    </div>
                    {((selectedDetail.user.trashedRoomsCreatedCount ?? 0) > 0 ||
                      selectedDetail.ownedRooms.some((r) => r.isDeleted)) && (
                      <label className="flex cursor-pointer items-center gap-2 font-semibold text-[var(--ink-primary)]">
                        <input
                          type="checkbox"
                          checked={restoreOwnedRooms}
                          onChange={(e) => setRestoreOwnedRooms(e.target.checked)}
                          className="h-4 w-4 accent-[var(--status-finalized-solid)]"
                        />
                        <span>
                          Khôi phục kèm các phòng bị xóa cùng tài khoản (hiện có{" "}
                          {selectedDetail.user.trashedRoomsCreatedCount ??
                            selectedDetail.ownedRooms.filter((r) => r.isDeleted).length}{" "}
                          phòng trong thùng rác)
                        </span>
                      </label>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={Boolean(modalBusy)}
                        onClick={() => void handleRestoreUser()}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-[var(--status-finalized-solid)] px-3.5 font-semibold text-white"
                      >
                        {modalBusy === "restore_user" ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>Khôi phục tài khoản</span>
                      </button>
                      {isSuperAdmin && !deleteConfirmMode && (
                        <button
                          type="button"
                          onClick={() => setDeleteConfirmMode("hard")}
                          className="inline-flex min-h-9 items-center gap-1 rounded-xl bg-[var(--status-danger-solid)] px-3 font-semibold text-white"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Xóa vĩnh viễn</span>
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs text-[var(--status-danger)]">
                      <p className="font-bold">Vùng nguy hiểm: Xóa tài khoản</p>
                      <p>
                        Đưa vào thùng rác (khóa đăng nhập, giữ dữ liệu để khôi phục). Super Admin có
                        thể xóa vĩnh viễn.
                      </p>
                    </div>
                    {!deleteConfirmMode && (
                      <button
                        type="button"
                        onClick={() => setDeleteConfirmMode("soft")}
                        className="inline-flex min-h-9 items-center gap-1 rounded-xl bg-[var(--status-danger-solid)] px-3 text-xs font-semibold text-white"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Đưa vào thùng rác</span>
                      </button>
                    )}
                  </div>
                )}

                {deleteConfirmMode && (() => {
                  const activeOwnedCount = selectedDetail.user.roomsCreatedCount;
                  const totalOwnedCount =
                    activeOwnedCount + (selectedDetail.user.trashedRoomsCreatedCount ?? 0);
                  const shownCount =
                    deleteConfirmMode === "hard" ? totalOwnedCount : activeOwnedCount;
                  return (
                  <div className="space-y-2.5 border-t border-[var(--status-danger)]/20 pt-2.5 text-xs">
                    {shownCount > 0 && (
                      <label className="flex cursor-pointer items-center gap-2 font-semibold text-[var(--status-danger)]">
                        <input
                          type="checkbox"
                          checked={deleteOwnedRooms}
                          onChange={(e) => setDeleteOwnedRooms(e.target.checked)}
                          className="h-4 w-4 accent-[var(--status-danger-solid)]"
                        />
                        <span>
                          {deleteConfirmMode === "hard"
                            ? `Xóa vĩnh viễn kèm ${shownCount} phòng do người này làm chủ`
                            : `Đưa kèm ${shownCount} phòng đang hoạt động do người này làm chủ vào thùng rác`}
                        </span>
                      </label>
                    )}
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={Boolean(modalBusy)}
                        onClick={() => void handleDeleteUser(deleteConfirmMode === "hard")}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-[var(--status-danger-solid)] px-3.5 font-semibold text-white"
                      >
                        {modalBusy === "delete_user" && (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        )}
                        <span>
                          {deleteConfirmMode === "hard"
                            ? "Xác nhận xóa vĩnh viễn"
                            : "Xác nhận đưa vào thùng rác"}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(modalBusy)}
                        onClick={() => setDeleteConfirmMode(null)}
                        className="min-h-9 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 font-semibold"
                      >
                        Hủy
                      </button>
                    </div>
                  </div>
                  );
                })()}
              </section>
            )}
          </div>
        </ModalFrame>
      )}
    </div>
  );
}


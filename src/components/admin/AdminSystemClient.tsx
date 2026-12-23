"use client";

import {
  AlertTriangle,
  CheckCircle2,
  DatabaseZap,
  HardDrive,
  Loader2,
  Save,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import { useState } from "react";
import { ModalFrame } from "@/components/ui/ModalFrame";
import { SelectMenu, type SelectMenuOption } from "@/components/ui/SelectMenu";
import { useBodyScrollLock } from "@/lib/client/use-body-scroll-lock";
import type { AdminDashboardStats, AdminDirectoryEntry } from "@/lib/data/admin";
import type { AppSettingsDto, GlobalNoticeTone } from "@/lib/data/app-settings";
import type { AdminRole } from "@/lib/security/admin-auth";

const TONE_OPTIONS: SelectMenuOption[] = [
  { value: "info", label: "Thông tin (Trung tính)" },
  { value: "success", label: "Thành công (Xanh lá)" },
  { value: "warning", label: "Cảnh báo (Vàng)" },
  { value: "danger", label: "Khẩn cấp (Đỏ)" },
];

const ADMIN_ROLE_OPTIONS: SelectMenuOption[] = [
  { value: "admin", label: "Admin" },
  { value: "super_admin", label: "Super Admin" },
];

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function AdminSystemClient({
  initialSettings,
  initialTeam,
  storageStats,
  adminRole,
  currentAdminId,
}: {
  initialSettings: AppSettingsDto;
  initialTeam: AdminDirectoryEntry[];
  storageStats: { totalPhotos: number; totalPhotoBytes: number; expiredRooms: number };
  adminRole: AdminRole;
  currentAdminId: string;
}) {
  const isSuperAdmin = adminRole === "super_admin";

  const [settings, setSettings] = useState<AppSettingsDto>(initialSettings);
  const [team, setTeam] = useState<AdminDirectoryEntry[]>(initialTeam);
  const [liveStorageStats, setLiveStorageStats] = useState(storageStats);

  const [newAdminId, setNewAdminId] = useState("");
  const [newAdminRole, setNewAdminRole] = useState<AdminRole>("admin");
  const [newAdminNote, setNewAdminNote] = useState("");
  const [purgeDays, setPurgeDays] = useState(7);

  const [revokeTarget, setRevokeTarget] = useState<{ userId: string; name: string } | null>(null);
  const [purgeConfirmOpen, setPurgeConfirmOpen] = useState(false);

  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useBodyScrollLock(Boolean(revokeTarget) || purgeConfirmOpen);

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!isSuperAdmin) return;
    setBusy("save_settings");
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/system/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          maintenanceMode: settings.maintenanceMode,
          maintenanceMessage: settings.maintenanceMessage,
          allowRegistrations: settings.allowRegistrations,
          allowRoomCreation: settings.allowRoomCreation,
          allowPhotoUploads: settings.allowPhotoUploads,
          globalNoticeEnabled: settings.globalNoticeEnabled,
          globalNoticeText: settings.globalNoticeText,
          globalNoticeTone: settings.globalNoticeTone,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        settings?: AppSettingsDto;
        error?: { message?: string };
      };
      if (!res.ok || !data.settings) {
        setError(data.error?.message || "Không thể lưu cấu hình hệ thống.");
        return;
      }
      setSettings(data.settings);
      setNotice("Đã lưu cấu hình vận hành toàn hệ thống.");
    } catch {
      setError("Mất kết nối khi lưu cấu hình.");
    } finally {
      setBusy(null);
    }
  }

  async function handleClearCache(scope: "lobby" | "feed" | "seasonal" | "settings" | "all") {
    setBusy(`cache-${scope}`);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/system/cache", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      if (!res.ok) {
        setError(data.error?.message || "Không thể xóa cache Redis.");
        return;
      }
      setNotice(`Đã xóa bộ nhớ đệm Redis (${scope}).`);
    } catch {
      setError("Mất kết nối khi xóa cache.");
    } finally {
      setBusy(null);
    }
  }

  async function handleGrantAdmin(e: React.FormEvent) {
    e.preventDefault();
    if (!newAdminId.trim()) return;
    setBusy("grant_admin");
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/team", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier: newAdminId.trim(),
          role: newAdminRole,
          note: newAdminNote.trim() || null,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        member?: AdminDirectoryEntry;
        error?: { message?: string };
      };
      if (!res.ok || !data.member) {
        setError(data.error?.message || "Không thể thêm quản trị viên.");
        return;
      }
      setTeam((prev) => {
        const idx = prev.findIndex((a) => a.userId === data.member!.userId);
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = data.member!;
          return copy;
        }
        return [...prev, data.member!];
      });
      setNewAdminId("");
      setNewAdminNote("");
      setNotice(
        data.member.hasEnvKey
          ? `Đã cấp quyền cho ${data.member.displayName}.`
          : `Đã thêm ${data.member.displayName} vào DB. Nhớ gắn UUID vào ADMIN_USER_IDS để kích hoạt khóa kép!`,
      );
    } catch {
      setError("Mất kết nối khi thêm quản trị viên.");
    } finally {
      setBusy(null);
    }
  }

  async function handleChangeRole(userId: string, nextRole: AdminRole) {
    setBusy(`role-${userId}`);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/team/${encodeURIComponent(userId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: nextRole }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        member?: AdminDirectoryEntry;
        error?: { message?: string };
      };
      if (!res.ok || !data.member) {
        setError(data.error?.message || "Không thể đổi vai trò.");
        return;
      }
      setTeam((prev) => prev.map((m) => (m.userId === userId ? data.member! : m)));
      setNotice(`Đã cập nhật vai trò cho ${data.member.displayName}.`);
    } finally {
      setBusy(null);
    }
  }

  async function handleRevokeAdmin(userId: string, name: string) {
    setBusy(`revoke-${userId}`);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/team/${encodeURIComponent(userId)}`, {
        method: "DELETE",
      });
      const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      if (!res.ok) {
        setError(data.error?.message || "Không thể gỡ quyền quản trị.");
        return;
      }
      setRevokeTarget(null);
      setTeam((prev) => prev.filter((m) => m.userId !== userId));
      setNotice(`Đã thu hồi quyền quản trị của ${name}.`);
    } finally {
      setBusy(null);
    }
  }

  async function refreshStorageStats() {
    try {
      const res = await fetch("/api/admin/overview", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json().catch(() => ({}))) as { stats?: AdminDashboardStats };
      if (data.stats?.counts) {
        setLiveStorageStats({
          totalPhotos: data.stats.counts.totalPhotos,
          totalPhotoBytes: data.stats.counts.totalPhotoBytes,
          expiredRooms: data.stats.counts.expiredRooms,
        });
      }
    } catch {
      // Bỏ qua lỗi làm mới phụ
    }
  }

  async function handlePurgeExpired() {
    setBusy("purge");
    setError(null);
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
        setError(data.error?.message || "Không thể dọn phòng hết hạn.");
        return;
      }
      setPurgeConfirmOpen(false);
      setNotice(
        data.deletedCount
          ? `Đã dọn ${data.deletedCount} phòng hết hạn quá ${purgeDays} ngày.`
          : `Không có phòng nào hết hạn quá ${purgeDays} ngày.`,
      );
      await refreshStorageStats();
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
        <div className="flex items-center gap-2">
          <Settings2 className="h-5 w-5 text-[var(--accent-brick)]" aria-hidden="true" />
          <h1 className="text-xl font-bold tracking-[-0.02em]">Cấu hình hệ thống &amp; Vận hành</h1>
        </div>
        <p className="mt-1 text-xs text-[var(--ink-secondary)]">
          Quản lý công tắc bảo trì, thông báo toàn web, bộ nhớ đệm Redis, dọn lưu trữ R2 và đội
          ngũ quản trị viên.
        </p>
      </section>

      {!settings.migrationReady && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-[var(--status-warning)]/35 bg-[var(--status-warning-soft)] p-4 text-sm text-[var(--status-warning)]"
        >
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-bold">Chưa chạy migration 0017 trên Supabase</p>
            <p className="text-xs">
              Hãy chạy file{" "}
              <code>supabase/migrations/0017_admin_full_control_and_system_settings.sql</code> trong
              Supabase SQL Editor để lưu công tắc bảo trì, thông báo toàn web và khóa tài khoản tức
              thì.
            </p>
          </div>
        </div>
      )}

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

      {/* Emergency Switches & Notice */}
      <form
        onSubmit={(e) => void handleSaveSettings(e)}
        className="space-y-4 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold">Công tắc vận hành &amp; Bảo trì</h2>
          {!isSuperAdmin && (
            <span className="rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--ink-secondary)]">
              Chỉ Super Admin được sửa
            </span>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex cursor-pointer items-start justify-between gap-3 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] p-3.5 text-sm">
            <span>
              <strong className="block text-[var(--ink-primary)]">Chế độ bảo trì</strong>
              <span className="text-xs text-[var(--ink-secondary)]">
                Chỉ Admin vào được app, người dùng thấy màn hình bảo trì.
              </span>
            </span>
            <input
              type="checkbox"
              disabled={!isSuperAdmin}
              checked={settings.maintenanceMode}
              onChange={(e) =>
                setSettings((prev) => ({ ...prev, maintenanceMode: e.target.checked }))
              }
              className="mt-1 h-5 w-5 shrink-0 accent-[var(--accent-brick)]"
            />
          </label>

          <label className="flex cursor-pointer items-start justify-between gap-3 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] p-3.5 text-sm">
            <span>
              <strong className="block text-[var(--ink-primary)]">Cho phép đăng ký mới</strong>
              <span className="text-xs text-[var(--ink-secondary)]">
                Tắt tạm khi bị spam tạo tài khoản Email / Google.
              </span>
            </span>
            <input
              type="checkbox"
              disabled={!isSuperAdmin}
              checked={settings.allowRegistrations}
              onChange={(e) =>
                setSettings((prev) => ({ ...prev, allowRegistrations: e.target.checked }))
              }
              className="mt-1 h-5 w-5 shrink-0 accent-[var(--accent-brick)]"
            />
          </label>

          <label className="flex cursor-pointer items-start justify-between gap-3 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] p-3.5 text-sm">
            <span>
              <strong className="block text-[var(--ink-primary)]">Cho phép tạo phòng mới</strong>
              <span className="text-xs text-[var(--ink-secondary)]">
                Admin vẫn tạo được phòng bình thường để kiểm thử.
              </span>
            </span>
            <input
              type="checkbox"
              disabled={!isSuperAdmin}
              checked={settings.allowRoomCreation}
              onChange={(e) =>
                setSettings((prev) => ({ ...prev, allowRoomCreation: e.target.checked }))
              }
              className="mt-1 h-5 w-5 shrink-0 accent-[var(--accent-brick)]"
            />
          </label>

          <label className="flex cursor-pointer items-start justify-between gap-3 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] p-3.5 text-sm">
            <span>
              <strong className="block text-[var(--ink-primary)]">Cho phép tải ảnh mới</strong>
              <span className="text-xs text-[var(--ink-secondary)]">
                Khóa tạm nếu Cloudflare R2 sắp chạm quota.
              </span>
            </span>
            <input
              type="checkbox"
              disabled={!isSuperAdmin}
              checked={settings.allowPhotoUploads}
              onChange={(e) =>
                setSettings((prev) => ({ ...prev, allowPhotoUploads: e.target.checked }))
              }
              className="mt-1 h-5 w-5 shrink-0 accent-[var(--accent-brick)]"
            />
          </label>
        </div>

        <label className="block space-y-1 text-xs">
          <span className="font-semibold text-[var(--ink-secondary)]">Lời nhắn bảo trì</span>
          <input
            type="text"
            maxLength={320}
            disabled={!isSuperAdmin}
            value={settings.maintenanceMessage}
            onChange={(e) =>
              setSettings((prev) => ({ ...prev, maintenanceMessage: e.target.value }))
            }
            className="min-h-10 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3 text-sm"
          />
        </label>

        <div className="space-y-3 border-t border-[var(--border-paper)] pt-4">
          <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-bold">
            <input
              type="checkbox"
              disabled={!isSuperAdmin}
              checked={settings.globalNoticeEnabled}
              onChange={(e) =>
                setSettings((prev) => ({ ...prev, globalNoticeEnabled: e.target.checked }))
              }
              className="h-4 w-4 accent-[var(--accent-brick)]"
            />
            <span>Bật dải thông báo toàn hệ thống</span>
          </label>

          <div className="grid gap-3 sm:grid-cols-[1fr_200px]">
            <input
              type="text"
              maxLength={280}
              disabled={!isSuperAdmin}
              value={settings.globalNoticeText}
              onChange={(e) =>
                setSettings((prev) => ({ ...prev, globalNoticeText: e.target.value }))
              }
              placeholder="Ví dụ: Tối nay 23:00 hệ thống bảo trì khoảng 10 phút..."
              className="min-h-11 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3 text-sm"
            />
            <SelectMenu
              ariaLabel="Màu thông báo toàn hệ thống"
              value={settings.globalNoticeTone}
              options={TONE_OPTIONS}
              disabled={!isSuperAdmin}
              onChange={(val) =>
                setSettings((prev) => ({
                  ...prev,
                  globalNoticeTone: val as GlobalNoticeTone,
                }))
              }
            />
          </div>
        </div>

        {isSuperAdmin && (
          <button
            type="submit"
            disabled={busy === "save_settings"}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--accent-brick-solid)] px-4 text-sm font-semibold text-white hover:bg-[var(--accent-brick-solid-hover)] disabled:opacity-60"
          >
            {busy === "save_settings" ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="h-4 w-4" aria-hidden="true" />
            )}
            <span>Lưu cấu hình hệ thống</span>
          </button>
        )}
      </form>

      {/* Cache & Storage */}
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="space-y-4 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
          <div className="flex items-center gap-2">
            <DatabaseZap className="h-5 w-5 text-[var(--accent-brick)]" aria-hidden="true" />
            <h2 className="text-base font-bold">Quản lý bộ nhớ đệm Redis</h2>
          </div>
          <p className="text-xs text-[var(--ink-secondary)]">
            Xóa nhanh cache nếu dữ liệu hiển thị ngoài sảnh chờ, feed ảnh hoặc mùa lễ chưa kịp cập
            nhật.
          </p>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["lobby", "Cache Sảnh chờ"],
                ["feed", "Cache Feed ảnh"],
                ["seasonal", "Cache Mùa lễ"],
                ["settings", "Cache Cài đặt"],
              ] as const
            ).map(([scope, label]) => (
              <button
                key={scope}
                type="button"
                disabled={busy !== null}
                onClick={() => void handleClearCache(scope)}
                className="min-h-9 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3 text-xs font-semibold hover:bg-[var(--bg-subtle)] disabled:opacity-50"
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleClearCache("all")}
              className="min-h-9 rounded-xl bg-[var(--ink-primary)] px-3.5 text-xs font-semibold text-[var(--bg-paper)] disabled:opacity-50"
            >
              Xóa toàn bộ cache
            </button>
          </div>
        </section>

        <section className="space-y-4 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
          <div className="flex items-center gap-2">
            <HardDrive className="h-5 w-5 text-[var(--accent-brick)]" aria-hidden="true" />
            <h2 className="text-base font-bold">Lưu trữ R2 &amp; Dọn dẹp</h2>
          </div>
          <dl className="grid grid-cols-3 gap-2.5 text-center text-xs">
            <div className="rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] p-3">
              <dt className="text-[var(--ink-muted)]">Tổng ảnh</dt>
              <dd className="mt-0.5 text-base font-bold tabular-nums">
                {liveStorageStats.totalPhotos}
              </dd>
            </div>
            <div className="rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] p-3">
              <dt className="text-[var(--ink-muted)]">Dung lượng ước tính</dt>
              <dd className="mt-0.5 text-base font-bold tabular-nums">
                {formatBytes(liveStorageStats.totalPhotoBytes)}
              </dd>
            </div>
            <div className="rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] p-3">
              <dt className="text-[var(--ink-muted)]">Phòng hết hạn</dt>
              <dd className="mt-0.5 text-base font-bold tabular-nums">
                {liveStorageStats.expiredRooms}
              </dd>
            </div>
          </dl>
          {isSuperAdmin && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span>Dọn phòng hết hạn quá</span>
              <input
                type="number"
                min={1}
                max={365}
                value={purgeDays}
                onChange={(e) => setPurgeDays(Number(e.target.value) || 7)}
                className="min-h-9 w-16 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-paper)] px-2 tabular-nums"
              />
              <span>ngày</span>
              <button
                type="button"
                disabled={busy === "purge"}
                onClick={() => setPurgeConfirmOpen(true)}
                className="inline-flex min-h-9 items-center gap-1 rounded-xl bg-[var(--status-danger-solid)] px-3 font-semibold text-white disabled:opacity-60"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Dọn ngay</span>
              </button>
            </div>
          )}
        </section>
      </div>

      {/* Admin Team Management */}
      <section className="space-y-4 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[var(--status-finalized)]" aria-hidden="true" />
            <h2 className="text-base font-bold">Quản lý đội ngũ Admin (Dual-Key)</h2>
          </div>
          <p className="text-xs text-[var(--ink-muted)]">
            Admin mới chỉ đăng nhập được khi có mặt ở cả <code>admin_users</code> lẫn env{" "}
            <code>ADMIN_USER_IDS</code>.
          </p>
        </div>

        <ul className="space-y-2.5">
          {team.map((entry) => {
            const isSelf = entry.userId.toLowerCase() === currentAdminId.toLowerCase();
            return (
              <li
                key={entry.userId}
                className="flex flex-col gap-3 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] p-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-sm font-bold">{entry.displayName}</span>
                    {entry.hasEnvKey ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--status-finalized-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--status-finalized)]">
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        Khớp 2 khóa
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--status-warning-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--status-warning)]">
                        <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                        Thiếu ADMIN_USER_IDS
                      </span>
                    )}
                  </div>
                  <p className="truncate text-xs text-[var(--ink-muted)]">
                    {entry.email || entry.userId}
                    {entry.note ? ` · ${entry.note}` : ""}
                  </p>
                </div>

                {isSuperAdmin && !isSelf ? (
                  <div className="flex shrink-0 items-center gap-2">
                    <div className="w-36">
                      <SelectMenu
                        ariaLabel={`Vai trò của ${entry.displayName}`}
                        value={entry.role}
                        options={ADMIN_ROLE_OPTIONS}
                        disabled={busy !== null}
                        menuAlign="right"
                        onChange={(val) =>
                          void handleChangeRole(entry.userId, val as AdminRole)
                        }
                      />
                    </div>
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() =>
                        setRevokeTarget({ userId: entry.userId, name: entry.displayName })
                      }
                      className="inline-flex min-h-11 items-center gap-1 rounded-xl bg-[var(--status-danger-soft)] px-3 text-xs font-semibold text-[var(--status-danger)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Gỡ</span>
                    </button>
                  </div>
                ) : (
                  <span className="shrink-0 rounded-full bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-semibold text-[var(--ink-secondary)]">
                    {entry.role === "super_admin" ? "Super Admin" : "Admin"}
                    {isSelf ? " (Bạn)" : ""}
                  </span>
                )}
              </li>
            );
          })}
        </ul>

        {isSuperAdmin && (
          <form
            onSubmit={(e) => void handleGrantAdmin(e)}
            className="grid gap-2.5 border-t border-[var(--border-paper)] pt-4 sm:grid-cols-[1fr_150px_180px_auto]"
          >
            <input
              type="text"
              required
              value={newAdminId}
              onChange={(e) => setNewAdminId(e.target.value)}
              placeholder="Email hoặc UUID người dùng..."
              className="min-h-11 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3 text-xs"
            />
            <SelectMenu
              ariaLabel="Chọn vai trò cấp mới"
              value={newAdminRole}
              options={ADMIN_ROLE_OPTIONS}
              onChange={(val) => setNewAdminRole(val as AdminRole)}
            />
            <input
              type="text"
              maxLength={160}
              value={newAdminNote}
              onChange={(e) => setNewAdminNote(e.target.value)}
              placeholder="Ghi chú (tùy chọn)"
              className="min-h-11 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3 text-xs"
            />
            <button
              type="submit"
              disabled={busy === "grant_admin"}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-[var(--ink-primary)] px-4 text-xs font-semibold text-[var(--bg-paper)] disabled:opacity-60"
            >
              <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Cấp quyền</span>
            </button>
          </form>
        )}
      </section>

      {/* Revoke Admin Confirm Modal */}
      {revokeTarget && (
        <ModalFrame
          titleId="admin-revoke-confirm-title"
          size="md"
          onClose={() => setRevokeTarget(null)}
          disableDismiss={busy !== null}
        >
          <div className="flex shrink-0 items-center justify-between border-b border-[var(--border-paper)] px-5 py-4">
            <h2 id="admin-revoke-confirm-title" className="text-base font-bold">
              Thu hồi quyền quản trị?
            </h2>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => setRevokeTarget(null)}
              aria-label="Đóng"
              className="flex h-10 w-10 items-center justify-center rounded-xl text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          <div className="space-y-4 p-5 text-sm">
            <div className="flex items-start gap-2.5 rounded-xl border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] p-3 text-xs text-[var(--status-danger)]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p>
                Tài khoản <strong>&ldquo;{revokeTarget.name}&rdquo;</strong> sẽ bị gỡ khỏi bảng{" "}
                <code>admin_users</code> và mất quyền vào trang Quản trị ngay lập tức.
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => setRevokeTarget(null)}
                className="min-h-10 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-4 text-xs font-semibold"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void handleRevokeAdmin(revokeTarget.userId, revokeTarget.name)}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--status-danger-solid)] px-4 text-xs font-semibold text-white"
              >
                {busy?.startsWith("revoke-") && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                )}
                <span>Thu hồi quyền</span>
              </button>
            </div>
          </div>
        </ModalFrame>
      )}

      {/* Purge Expired Confirm Modal */}
      {purgeConfirmOpen && (
        <ModalFrame
          titleId="admin-system-purge-title"
          size="md"
          onClose={() => setPurgeConfirmOpen(false)}
          disableDismiss={busy === "purge"}
        >
          <div className="flex shrink-0 items-center justify-between border-b border-[var(--border-paper)] px-5 py-4">
            <h2 id="admin-system-purge-title" className="text-base font-bold">
              Dọn phòng đã hết hạn quá {purgeDays} ngày?
            </h2>
            <button
              type="button"
              disabled={busy === "purge"}
              onClick={() => setPurgeConfirmOpen(false)}
              aria-label="Đóng"
              className="flex h-10 w-10 items-center justify-center rounded-xl text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          <div className="space-y-4 p-5 text-sm">
            <div className="flex items-start gap-2.5 rounded-xl border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] p-3 text-xs text-[var(--status-danger)]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p>
                Tối đa 100 phòng hết hạn quá <strong>{purgeDays} ngày</strong> sẽ bị xóa vĩnh viễn
                cùng ảnh bìa &amp; ảnh bài đăng trên Cloudflare R2.
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={busy === "purge"}
                onClick={() => setPurgeConfirmOpen(false)}
                className="min-h-10 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-4 text-xs font-semibold"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={busy === "purge"}
                onClick={() => void handlePurgeExpired()}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--status-danger-solid)] px-4 text-xs font-semibold text-white"
              >
                {busy === "purge" && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                )}
                <span>{busy === "purge" ? "Đang dọn…" : "Dọn ngay"}</span>
              </button>
            </div>
          </div>
        </ModalFrame>
      )}
    </div>
  );
}

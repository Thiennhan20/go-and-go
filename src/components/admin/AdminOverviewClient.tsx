"use client";

import {
  Activity,
  Camera,
  CheckCircle2,
  ClipboardList,
  Database,
  FolderKanban,
  HardDrive,
  MessageSquare,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
  Wrench,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { getAdminActionLabel } from "@/lib/admin/action-labels";
import type { AdminDashboardStats } from "@/lib/data/admin";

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

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function AdminOverviewClient({ initialStats }: { initialStats: AdminDashboardStats }) {
  const [stats, setStats] = useState<AdminDashboardStats>(initialStats);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleRefresh() {
    setRefreshing(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/overview?refresh=1", { cache: "no-store" });
      const data = (await res.json().catch(() => ({}))) as {
        stats?: AdminDashboardStats;
        error?: { message?: string };
      };
      if (!res.ok || !data.stats) {
        setError(data.error?.message || "Không thể làm mới dữ liệu.");
        return;
      }
      setStats(data.stats);
    } catch {
      setError("Mất kết nối khi làm mới tổng quan.");
    } finally {
      setRefreshing(false);
    }
  }

  const metricCards = [
    {
      label: "Người dùng",
      value: stats.counts.totalUsers,
      sub: `+${stats.growth.newUsers24h} / 24h · +${stats.growth.newUsers7d} / 7n`,
      extra: stats.counts.bannedUsers > 0 ? `${stats.counts.bannedUsers} đang khóa` : null,
      icon: Users,
      tone: "text-[var(--accent-brick)]",
      href: "/admin/users",
    },
    {
      label: "Phòng đang mở sảnh",
      value: stats.counts.activeRooms,
      sub: `${stats.counts.totalRooms} tổng · ${stats.counts.expiredRooms} đã đóng sảnh`,
      extra: `+${stats.growth.newRooms24h} phòng / 24h`,
      icon: Activity,
      tone: "text-[var(--status-finalized)]",
      href: "/admin/rooms?status=active",
    },
    {
      label: "Ảnh & dung lượng R2",
      value: stats.counts.totalPhotos,
      sub: `~${formatBytes(stats.counts.totalPhotoBytes)}`,
      extra: `+${stats.growth.newPhotos24h} ảnh / 24h`,
      icon: Camera,
      tone: "text-[var(--status-warning)]",
      href: "/admin/moderation",
    },
    {
      label: "Bình luận",
      value: stats.counts.totalComments,
      sub: `Tăng +${stats.growth.newRooms7d} phòng / 7n`,
      extra: null,
      icon: MessageSquare,
      tone: "text-[var(--ink-primary)]",
      href: "/admin/moderation?tab=comments",
    },
  ];

  const hasEmergencyLocks =
    stats.appSettings.maintenanceMode ||
    !stats.appSettings.allowRegistrations ||
    !stats.appSettings.allowRoomCreation ||
    !stats.appSettings.allowPhotoUploads;

  return (
    <div className="space-y-6">
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
        <div className="space-y-1">
          <h1 className="text-xl font-bold tracking-[-0.02em] sm:text-2xl">
            Tổng quan hệ thống
          </h1>
          <p className="text-sm text-[var(--ink-secondary)]">
            Giám sát trực tiếp số liệu, hạ tầng, kiểm duyệt và công tắc vận hành toàn web.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void handleRefresh()}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3.5 text-sm font-semibold hover:bg-[var(--bg-subtle)] disabled:opacity-60"
          >
            <RefreshCw
              className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>{refreshing ? "Đang tải…" : "Làm mới"}</span>
          </button>
          <Link
            href="/admin/rooms"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--accent-brick-solid)] px-4 text-sm font-semibold text-white hover:bg-[var(--accent-brick-solid-hover)]"
          >
            <FolderKanban className="h-4 w-4" aria-hidden="true" />
            <span>Quản lý phòng</span>
          </Link>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] px-4 py-3 text-sm text-[var(--status-danger)]"
        >
          {error}
        </div>
      )}

      {hasEmergencyLocks && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--status-warning)]/35 bg-[var(--status-warning-soft)] px-4 py-3 text-sm text-[var(--status-warning)]">
          <div className="flex items-center gap-2 font-semibold">
            <Wrench className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              Đang bật giới hạn vận hành:{" "}
              {[
                stats.appSettings.maintenanceMode && "Chế độ bảo trì",
                !stats.appSettings.allowRegistrations && "Khóa đăng ký",
                !stats.appSettings.allowRoomCreation && "Khóa tạo phòng",
                !stats.appSettings.allowPhotoUploads && "Khóa tải ảnh",
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </div>
          <Link href="/admin/system" className="text-xs font-bold underline">
            Điều chỉnh →
          </Link>
        </div>
      )}

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {metricCards.map((card) => {
          const Icon = card.icon;
          return (
            <Link
              key={card.label}
              href={card.href}
              className="group space-y-1.5 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-4 transition-colors hover:border-[var(--border-strong)]"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-[var(--ink-muted)]">
                <span>{card.label}</span>
                <Icon className={`h-4 w-4 ${card.tone}`} aria-hidden="true" />
              </div>
              <p className="text-2xl font-bold tabular-nums text-[var(--ink-primary)]">
                {card.value}
              </p>
              <p className="text-[11px] font-medium tabular-nums text-[var(--ink-secondary)]">
                {card.sub}
              </p>
              {card.extra && (
                <p className="text-[11px] font-semibold tabular-nums text-[var(--accent-brick)]">
                  {card.extra}
                </p>
              )}
            </Link>
          );
        })}
      </section>

      <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Trash2 className="h-4 w-4 text-[var(--ink-secondary)]" aria-hidden="true" />
            <h2 className="text-sm font-bold text-[var(--ink-primary)]">
              Thùng rác (Dữ liệu xóa mềm)
            </h2>
          </div>
          <span className="text-xs font-medium tabular-nums text-[var(--ink-muted)]">
            Dung lượng ảnh R2 trong thùng rác: ~{formatBytes(stats.trash.photoBytes)}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <Link
            href="/admin/rooms?status=deleted"
            className="rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] px-3.5 py-2.5 transition-colors hover:border-[var(--border-strong)]"
          >
            <p className="text-[11px] font-semibold text-[var(--ink-muted)]">Phòng đã xóa</p>
            <p className="mt-0.5 text-lg font-bold tabular-nums">{stats.trash.rooms}</p>
          </Link>
          <Link
            href="/admin/moderation?tab=photos&status=deleted"
            className="rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] px-3.5 py-2.5 transition-colors hover:border-[var(--border-strong)]"
          >
            <p className="text-[11px] font-semibold text-[var(--ink-muted)]">Ảnh đã xóa</p>
            <p className="mt-0.5 text-lg font-bold tabular-nums">{stats.trash.photos}</p>
          </Link>
          <Link
            href="/admin/moderation?tab=comments&status=deleted"
            className="rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] px-3.5 py-2.5 transition-colors hover:border-[var(--border-strong)]"
          >
            <p className="text-[11px] font-semibold text-[var(--ink-muted)]">Bình luận đã xóa</p>
            <p className="mt-0.5 text-lg font-bold tabular-nums">{stats.trash.comments}</p>
          </Link>
          <Link
            href="/admin/users?status=deleted"
            className="rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] px-3.5 py-2.5 transition-colors hover:border-[var(--border-strong)]"
          >
            <p className="text-[11px] font-semibold text-[var(--ink-muted)]">Tài khoản đã xóa</p>
            <p className="mt-0.5 text-lg font-bold tabular-nums">{stats.trash.users}</p>
          </Link>
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="space-y-3 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FolderKanban className="h-5 w-5 text-[var(--accent-brick)]" aria-hidden="true" />
              <h2 className="text-base font-bold">Phòng mới tạo gần đây</h2>
            </div>
            <Link
              href="/admin/rooms"
              className="text-xs font-semibold text-[var(--accent-brick)] hover:underline"
            >
              Xem tất cả →
            </Link>
          </div>
          {stats.recentRooms.length === 0 ? (
            <p className="text-sm text-[var(--ink-muted)]">Chưa có phòng nào.</p>
          ) : (
            <ul className="space-y-2">
              {stats.recentRooms.map((r) => (
                <li key={r.id}>
                  <Link
                    href={`/admin/rooms/${r.id}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] px-3.5 py-2.5 text-sm hover:border-[var(--border-strong)]"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-[var(--ink-primary)]">{r.name}</p>
                      <p className="text-xs text-[var(--ink-muted)]">
                        {r.visibility === "private" ? "Riêng tư" : "Công khai"}
                      </p>
                    </div>
                    <span className="text-xs tabular-nums text-[var(--ink-muted)]">
                      {formatVietnamDateTime(r.createdAt)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="space-y-3 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="h-5 w-5 text-[var(--accent-brick)]" aria-hidden="true" />
              <h2 className="text-base font-bold">Người dùng mới nhất</h2>
            </div>
            <Link
              href="/admin/users"
              className="text-xs font-semibold text-[var(--accent-brick)] hover:underline"
            >
              Xem tất cả →
            </Link>
          </div>
          {stats.recentUsers.length === 0 ? (
            <p className="text-sm text-[var(--ink-muted)]">Chưa có người dùng nào.</p>
          ) : (
            <ul className="space-y-2">
              {stats.recentUsers.map((u) => (
                <li
                  key={u.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] px-3.5 py-2.5 text-sm"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-[var(--ink-primary)]">
                      {u.displayName}
                    </p>
                    <p className="truncate text-xs text-[var(--ink-muted)]">
                      {u.email || u.id.slice(0, 8)} ·{" "}
                      {u.authProvider === "google" ? "Google" : "Email"}
                    </p>
                  </div>
                  <span className="text-xs tabular-nums text-[var(--ink-muted)]">
                    {formatVietnamDateTime(u.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="space-y-4 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
          <div className="flex items-center gap-2">
            <Database className="h-5 w-5 text-[var(--accent-brick)]" aria-hidden="true" />
            <h2 className="text-base font-bold">Tình trạng hạ tầng & Bảo mật</h2>
          </div>

          <dl className="grid gap-2.5 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] px-3.5 py-2.5">
              <dt className="flex items-center gap-2 font-medium text-[var(--ink-secondary)]">
                <Database className="h-4 w-4 shrink-0" aria-hidden="true" />
                Supabase Postgres
              </dt>
              <dd
                className={`font-semibold ${
                  stats.health.database === "ok"
                    ? "text-[var(--status-finalized)]"
                    : "text-[var(--status-danger)]"
                }`}
              >
                {stats.health.database === "ok" ? "Hoạt động tốt" : "Lỗi kết nối"}
              </dd>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] px-3.5 py-2.5">
              <dt className="flex items-center gap-2 font-medium text-[var(--ink-secondary)]">
                <Activity className="h-4 w-4 shrink-0" aria-hidden="true" />
                Upstash Redis
              </dt>
              <dd
                className={`font-semibold ${
                  stats.health.cache === "ok"
                    ? "text-[var(--status-finalized)]"
                    : "text-[var(--status-warning)]"
                }`}
              >
                {stats.health.cache === "ok"
                  ? "Đang hoạt động"
                  : stats.health.cache === "unconfigured"
                    ? "Chưa cấu hình"
                    : "Suy giảm"}
              </dd>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] px-3.5 py-2.5">
              <dt className="flex items-center gap-2 font-medium text-[var(--ink-secondary)]">
                <HardDrive className="h-4 w-4 shrink-0" aria-hidden="true" />
                Cloudflare R2
              </dt>
              <dd className="text-right text-xs font-semibold">
                <span
                  className={
                    stats.health.storage === "ok"
                      ? "text-[var(--status-finalized)]"
                      : "text-[var(--status-warning)]"
                  }
                >
                  {stats.health.storage === "ok" ? "Đã kết nối" : "Chưa cấu hình"}
                </span>
                {stats.health.r2CleanupQueue &&
                  (stats.health.r2CleanupQueue.queued > 0 ||
                    stats.health.r2CleanupQueue.failed > 0) && (
                    <span
                      className={`block font-normal ${
                        stats.health.r2CleanupQueue.failed > 0
                          ? "text-[var(--status-danger)]"
                          : "text-[var(--ink-muted)]"
                      }`}
                    >
                      Hàng đợi xóa: {stats.health.r2CleanupQueue.queued} chờ
                      {stats.health.r2CleanupQueue.failed > 0
                        ? ` · ${stats.health.r2CleanupQueue.failed} lỗi`
                        : ""}
                    </span>
                  )}
              </dd>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] px-3.5 py-2.5">
              <dt className="flex items-center gap-2 font-medium text-[var(--ink-secondary)]">
                <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                Chìa khóa kép Admin
              </dt>
              <dd className="font-semibold text-[var(--status-finalized)]">
                Bật ({stats.health.allowlistCount} UUID trong env)
              </dd>
            </div>

            <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] px-3.5 py-2.5">
              <dt className="flex items-center gap-2 font-medium text-[var(--ink-secondary)]">
                <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
                Hiệu ứng mùa lễ & AI
              </dt>
              <dd className="text-right text-xs font-semibold">
                <span
                  className={
                    !stats.health.seasonal.globalEnabled
                      ? "text-[var(--status-warning)]"
                      : stats.health.seasonal.activeEventName
                        ? "text-[var(--status-finalized)]"
                        : "text-[var(--ink-secondary)]"
                  }
                >
                  {!stats.health.seasonal.globalEnabled
                    ? "Đang tắt toàn web"
                    : stats.health.seasonal.activeEventName
                      ? stats.health.seasonal.activeEventName
                      : "Tắt (ngày thường)"}
                </span>
                <span className="block font-normal text-[var(--ink-muted)]">
                  Gemini: {stats.health.seasonal.geminiConfigured ? "OK" : "Thiếu"} · Flux:{" "}
                  {stats.health.seasonal.cloudflareAiConfigured ? "OK" : "Thiếu"}
                </span>
              </dd>
            </div>
          </dl>
        </section>

        <section className="space-y-4 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-[var(--status-finalized)]" aria-hidden="true" />
              <h2 className="text-base font-bold">Đội ngũ quản trị</h2>
            </div>
            <Link
              href="/admin/system"
              className="text-xs font-semibold text-[var(--accent-brick)] hover:underline"
            >
              Quản lý →
            </Link>
          </div>

          <ul className="space-y-2.5">
            {stats.adminDirectory.map((entry) => (
              <li
                key={entry.userId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] px-3.5 py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <p className="truncate text-sm font-semibold text-[var(--ink-primary)]">
                      {entry.displayName}
                    </p>
                    <span className="shrink-0 whitespace-nowrap rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-semibold text-[var(--ink-secondary)]">
                      {entry.role === "super_admin" ? "Super Admin" : "Admin"}
                    </span>
                  </div>
                  <p className="truncate text-xs text-[var(--ink-muted)]">
                    {entry.email || entry.userId}
                  </p>
                </div>

                {entry.hasEnvKey ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--status-finalized-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--status-finalized)]">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Khớp 2 khóa
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--status-warning-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--status-warning)]">
                    <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                    Thiếu env
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className="space-y-4 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ClipboardList className="h-5 w-5 text-[var(--accent-brick)]" aria-hidden="true" />
            <h2 className="text-base font-bold">Nhật ký quản trị gần nhất</h2>
          </div>
          <Link
            href="/admin/audit"
            className="inline-flex min-h-9 items-center px-1 text-xs font-semibold text-[var(--accent-brick)] hover:underline"
          >
            Xem tất cả →
          </Link>
        </div>

        {stats.recentAuditLogs.length === 0 ? (
          <div className="flex items-center gap-2 rounded-xl border border-dashed border-[var(--border-paper)] bg-[var(--bg-paper)] px-4 py-6 text-sm text-[var(--ink-muted)]">
            <MessageSquare className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Chưa có thao tác quản trị nào được ghi nhận.</span>
          </div>
        ) : (
          <ul className="space-y-2">
            {stats.recentAuditLogs.map((log) => (
              <li
                key={log.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] px-3.5 py-2.5 text-sm"
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="flex flex-wrap items-center gap-1.5 font-semibold text-[var(--ink-primary)]">
                    <span className="rounded bg-[var(--accent-brick-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--accent-brick)]">
                      {getAdminActionLabel(log.action)}
                    </span>
                    <span className="text-xs font-normal text-[var(--ink-secondary)]">
                      {log.targetType}
                      {log.targetId ? ` · ${log.targetId.slice(0, 8)}…` : ""}
                    </span>
                  </p>
                  <p className="truncate text-xs text-[var(--ink-muted)]">
                    {log.actorEmail || log.actorUserId || "Hệ thống"}
                    {typeof log.metadata?.name === "string" ? ` · "${log.metadata.name}"` : ""}
                  </p>
                </div>
                <span className="text-xs tabular-nums text-[var(--ink-muted)]">
                  {formatVietnamDateTime(log.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}


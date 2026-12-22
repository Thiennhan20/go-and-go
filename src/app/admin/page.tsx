import {
  Activity,
  Camera,
  CheckCircle2,
  ClipboardList,
  Database,
  FolderKanban,
  HardDrive,
  MessageSquare,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getAdminDashboardStats } from "@/lib/data/admin";
import { getVerifiedAdminSession } from "@/lib/security/admin-auth";

export const dynamic = "force-dynamic";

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

export default async function AdminOverviewPage() {
  const admin = await getVerifiedAdminSession();
  if (!admin) {
    notFound();
  }

  const stats = await getAdminDashboardStats(admin.adminClient);

  const metricCards = [
    {
      label: "Tổng người dùng",
      value: stats.counts.totalUsers,
      icon: Users,
      tone: "text-[var(--accent-brick)]",
    },
    {
      label: "Phòng đang mở (24h)",
      value: stats.counts.activeRooms,
      icon: Activity,
      tone: "text-[var(--status-finalized)]",
    },
    {
      label: "Tổng phòng đã tạo",
      value: stats.counts.totalRooms,
      icon: FolderKanban,
      tone: "text-[var(--ink-primary)]",
    },
    {
      label: "Ảnh & bình luận",
      value: `${stats.counts.totalPhotos} / ${stats.counts.totalComments}`,
      icon: Camera,
      tone: "text-[var(--status-warning)]",
    },
  ];

  return (
    <div className="space-y-6">
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
        <div className="space-y-1">
          <h1 className="text-xl font-bold tracking-[-0.02em] sm:text-2xl">
            Tổng quan hệ thống
          </h1>
          <p className="text-sm text-[var(--ink-secondary)]">
            Khu vực quản trị bảo vệ 2 lớp (Dual-Key: <code className="text-xs">admin_users</code> +{" "}
            <code className="text-xs">ADMIN_USER_IDS</code>).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/admin/rooms"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--accent-brick)] px-4 text-sm font-semibold text-white hover:bg-[var(--accent-brick-hover)]"
          >
            <FolderKanban className="h-4 w-4" aria-hidden="true" />
            <span>Quản lý phòng</span>
          </Link>
          <Link
            href="/admin/seasonal"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-4 text-sm font-semibold hover:bg-[var(--bg-subtle)]"
          >
            <Sparkles className="h-4 w-4 text-[var(--accent-brick)]" aria-hidden="true" />
            <span>Hiệu ứng mùa lễ</span>
          </Link>
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {metricCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-4 space-y-2"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-[var(--ink-muted)]">
                <span>{card.label}</span>
                <Icon className={`h-4 w-4 ${card.tone}`} aria-hidden="true" />
              </div>
              <p className="text-2xl font-bold tabular-nums text-[var(--ink-primary)]">
                {card.value}
              </p>
            </div>
          );
        })}
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Database className="h-5 w-5 text-[var(--accent-brick)]" aria-hidden="true" />
            <h2 className="text-base font-bold">Tình trạng hạ tầng & Bảo mật</h2>
          </div>

          <dl className="grid gap-2.5 text-sm">
            <div className="flex items-center justify-between rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] px-3.5 py-2.5">
              <dt className="flex items-center gap-2 font-medium text-[var(--ink-secondary)]">
                <Database className="h-4 w-4" aria-hidden="true" />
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

            <div className="flex items-center justify-between rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] px-3.5 py-2.5">
              <dt className="flex items-center gap-2 font-medium text-[var(--ink-secondary)]">
                <Activity className="h-4 w-4" aria-hidden="true" />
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

            <div className="flex items-center justify-between rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] px-3.5 py-2.5">
              <dt className="flex items-center gap-2 font-medium text-[var(--ink-secondary)]">
                <HardDrive className="h-4 w-4" aria-hidden="true" />
                Cloudflare R2
              </dt>
              <dd
                className={`font-semibold ${
                  stats.health.storage === "ok"
                    ? "text-[var(--status-finalized)]"
                    : "text-[var(--status-warning)]"
                }`}
              >
                {stats.health.storage === "ok" ? "Đã kết nối" : "Chưa cấu hình"}
              </dd>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] px-3.5 py-2.5">
              <dt className="flex items-center gap-2 font-medium text-[var(--ink-secondary)]">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                Chìa khóa kép Admin
              </dt>
              <dd className="font-semibold text-[var(--status-finalized)]">
                Bật ({stats.health.allowlistCount} UUID trong env)
              </dd>
            </div>

            <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] px-3.5 py-2.5">
              <dt className="flex items-center gap-2 font-medium text-[var(--ink-secondary)]">
                <Sparkles className="h-4 w-4" aria-hidden="true" />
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

        <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[var(--status-finalized)]" aria-hidden="true" />
            <h2 className="text-base font-bold">Danh sách tài khoản Admin</h2>
          </div>

          <ul className="space-y-2.5">
            {stats.adminDirectory.map((entry) => (
              <li
                key={entry.userId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] px-3.5 py-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-[var(--ink-primary)]">
                    {entry.displayName}{" "}
                    <span className="ml-1 rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-semibold text-[var(--ink-secondary)]">
                      {entry.role === "super_admin" ? "Super Admin" : "Admin"}
                    </span>
                  </p>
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
                    Thiếu ADMIN_USER_IDS
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ClipboardList className="h-5 w-5 text-[var(--accent-brick)]" aria-hidden="true" />
            <h2 className="text-base font-bold">Nhật ký quản trị gần nhất</h2>
          </div>
          <Link
            href="/admin/audit"
            className="text-xs font-semibold text-[var(--accent-brick)] hover:underline"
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
                  <p className="font-semibold text-[var(--ink-primary)]">
                    <code className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-xs">
                      {log.action}
                    </code>{" "}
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


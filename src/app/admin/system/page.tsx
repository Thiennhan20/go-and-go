import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminSystemClient } from "@/components/admin/AdminSystemClient";
import { getAdminDashboardStats, listAdminTeam } from "@/lib/data/admin";
import { getAppSettings } from "@/lib/data/app-settings";
import { type AdminSession, getVerifiedAdminSession } from "@/lib/security/admin-auth";

export const dynamic = "force-dynamic";

function AdminSystemSkeleton() {
  return (
    <div role="status" aria-label="Đang tải cấu hình hệ thống" className="space-y-5 animate-pulse">
      <span className="sr-only">Đang tải cấu hình hệ thống…</span>
      <div className="h-24 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)]" />
      <div className="h-64 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)]" />
      <div className="h-48 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)]" />
    </div>
  );
}

async function AdminSystemContent({ admin }: { admin: AdminSession }) {
  const [settings, team, stats] = await Promise.all([
    getAppSettings(admin.adminClient),
    listAdminTeam(admin.adminClient),
    getAdminDashboardStats(admin.adminClient, admin),
  ]);
  return (
    <AdminSystemClient
      initialSettings={settings}
      initialTeam={team}
      storageStats={{
        totalPhotos: stats.counts.totalPhotos,
        totalPhotoBytes: stats.counts.totalPhotoBytes,
        expiredRooms: stats.counts.expiredRooms,
      }}
      adminRole={admin.role}
      currentAdminId={admin.userId}
    />
  );
}

export default async function AdminSystemPage() {
  const admin = await getVerifiedAdminSession();
  if (!admin) {
    notFound();
  }

  return (
    <Suspense fallback={<AdminSystemSkeleton />}>
      <AdminSystemContent admin={admin} />
    </Suspense>
  );
}


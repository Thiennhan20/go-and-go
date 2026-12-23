import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminOverviewClient } from "@/components/admin/AdminOverviewClient";
import { getAdminDashboardStats } from "@/lib/data/admin";
import { type AdminSession, getVerifiedAdminSession } from "@/lib/security/admin-auth";

export const dynamic = "force-dynamic";

function AdminOverviewSkeleton() {
  return (
    <div role="status" aria-label="Đang tải thống kê hệ thống" className="space-y-6 animate-pulse">
      <span className="sr-only">Đang tải thống kê hệ thống…</span>
      <div className="h-24 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)]" />
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((idx) => (
          <div
            key={idx}
            className="h-28 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)]"
          />
        ))}
      </section>
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="h-64 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)]" />
        <div className="h-64 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)]" />
      </div>
    </div>
  );
}

async function AdminOverviewContent({ admin }: { admin: AdminSession }) {
  const stats = await getAdminDashboardStats(admin.adminClient, admin);
  return <AdminOverviewClient initialStats={stats} />;
}

export default async function AdminOverviewPage() {
  const admin = await getVerifiedAdminSession();
  if (!admin) {
    notFound();
  }

  return (
    <Suspense fallback={<AdminOverviewSkeleton />}>
      <AdminOverviewContent admin={admin} />
    </Suspense>
  );
}

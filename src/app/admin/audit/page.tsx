import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminAuditClient } from "@/components/admin/AdminAuditClient";
import { listAdminAuditLogs } from "@/lib/data/admin";
import { type AdminSession, getVerifiedAdminSession } from "@/lib/security/admin-auth";

export const dynamic = "force-dynamic";

function AdminAuditSkeleton() {
  return (
    <div role="status" aria-label="Đang tải nhật ký quản trị" className="space-y-4 animate-pulse">
      <span className="sr-only">Đang tải nhật ký quản trị…</span>
      <div className="space-y-3 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
        <div className="h-6 w-48 rounded bg-[var(--bg-subtle)]" />
        <div className="h-11 rounded-xl bg-[var(--bg-subtle)]" />
      </div>
      <div className="space-y-3 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
        {[0, 1, 2, 3, 4].map((idx) => (
          <div key={idx} className="h-14 rounded-xl bg-[var(--bg-subtle)]" />
        ))}
      </div>
    </div>
  );
}

async function AdminAuditContent({ admin }: { admin: AdminSession }) {
  const initialPage = await listAdminAuditLogs(admin.adminClient, { limit: 25 });
  return <AdminAuditClient initialPage={initialPage} />;
}

export default async function AdminAuditPage() {
  const admin = await getVerifiedAdminSession();
  if (!admin) {
    notFound();
  }

  return (
    <Suspense fallback={<AdminAuditSkeleton />}>
      <AdminAuditContent admin={admin} />
    </Suspense>
  );
}


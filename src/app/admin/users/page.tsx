import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminUsersClient } from "@/components/admin/AdminUsersClient";
import { listAdminUsers } from "@/lib/data/admin";
import { type AdminSession, getVerifiedAdminSession } from "@/lib/security/admin-auth";

export const dynamic = "force-dynamic";

function AdminUsersSkeleton() {
  return (
    <div role="status" aria-label="Đang tải danh sách người dùng" className="space-y-4 animate-pulse">
      <span className="sr-only">Đang tải danh sách người dùng…</span>
      <div className="h-32 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)]" />
      <div className="space-y-2.5">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-20 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)]" />
        ))}
      </div>
    </div>
  );
}

async function AdminUsersContent({
  admin,
  initialQuery,
  initialStatus,
}: {
  admin: AdminSession;
  initialQuery: string;
  initialStatus: "all" | "active" | "banned" | "admin" | "deleted";
}) {
  const initialPage = await listAdminUsers(admin.adminClient, {
    q: initialQuery || null,
    status: initialStatus,
    limit: 24,
  });
  return (
    <AdminUsersClient
      initialPage={initialPage}
      adminRole={admin.role}
      currentAdminId={admin.userId}
      initialQuery={initialQuery}
      initialStatus={initialStatus}
    />
  );
}

export default async function AdminUsersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string }>;
}) {
  const admin = await getVerifiedAdminSession();
  if (!admin) {
    notFound();
  }
  const sp = await searchParams;
  const initialQuery = typeof sp.q === "string" ? sp.q.trim() : "";
  const initialStatus =
    sp.status === "active" ||
    sp.status === "banned" ||
    sp.status === "admin" ||
    sp.status === "deleted"
      ? sp.status
      : "all";

  return (
    <Suspense fallback={<AdminUsersSkeleton />}>
      <AdminUsersContent
        admin={admin}
        initialQuery={initialQuery}
        initialStatus={initialStatus}
      />
    </Suspense>
  );
}

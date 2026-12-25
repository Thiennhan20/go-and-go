import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminModerationClient } from "@/components/admin/AdminModerationClient";
import {
  type AdminModerationStatusFilter,
  listAdminComments,
  listAdminPhotos,
} from "@/lib/data/admin";
import { type AdminSession, getVerifiedAdminSession } from "@/lib/security/admin-auth";

export const dynamic = "force-dynamic";

function AdminModerationSkeleton() {
  return (
    <div role="status" aria-label="Đang tải dữ liệu kiểm duyệt" className="space-y-4 animate-pulse">
      <span className="sr-only">Đang tải dữ liệu kiểm duyệt…</span>
      <div className="h-28 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)]" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
          <div key={i} className="aspect-square rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)]" />
        ))}
      </div>
    </div>
  );
}

async function AdminModerationContent({
  admin,
  initialTab,
  initialStatus,
  initialGroupId,
  initialUserId,
}: {
  admin: AdminSession;
  initialTab: "photos" | "comments";
  initialStatus: AdminModerationStatusFilter;
  initialGroupId: string;
  initialUserId: string;
}) {
  const filterOpts = {
    groupId: initialGroupId || null,
    userId: initialUserId || null,
    status: initialStatus,
  };
  const [photos, comments] = await Promise.all([
    listAdminPhotos(admin.adminClient, { ...filterOpts, limit: 24 }),
    listAdminComments(admin.adminClient, { ...filterOpts, limit: 30 }),
  ]);
  return (
    <AdminModerationClient
      initialPhotos={photos}
      initialComments={comments}
      adminRole={admin.role}
      initialTab={initialTab}
      initialStatus={initialStatus}
      initialGroupId={initialGroupId}
      initialUserId={initialUserId}
    />
  );
}

export default async function AdminModerationPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; status?: string; groupId?: string; userId?: string }>;
}) {
  const admin = await getVerifiedAdminSession();
  if (!admin) {
    notFound();
  }
  const sp = await searchParams;
  const initialTab = sp.tab === "comments" ? "comments" : "photos";
  const initialStatus: AdminModerationStatusFilter =
    sp.status === "deleted" || sp.status === "all" ? sp.status : "active";
  const initialGroupId = typeof sp.groupId === "string" ? sp.groupId.trim() : "";
  const initialUserId = typeof sp.userId === "string" ? sp.userId.trim() : "";

  return (
    <Suspense fallback={<AdminModerationSkeleton />}>
      <AdminModerationContent
        admin={admin}
        initialTab={initialTab}
        initialStatus={initialStatus}
        initialGroupId={initialGroupId}
        initialUserId={initialUserId}
      />
    </Suspense>
  );
}

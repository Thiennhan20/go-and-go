import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminRoomDetailClient } from "@/components/admin/AdminRoomDetailClient";
import { getAdminRoomDetail } from "@/lib/data/admin";
import { type AdminSession, getVerifiedAdminSession } from "@/lib/security/admin-auth";

export const dynamic = "force-dynamic";

function AdminRoomDetailSkeleton() {
  return (
    <div role="status" aria-label="Đang tải chi tiết phòng" className="space-y-5 animate-pulse">
      <span className="sr-only">Đang tải chi tiết phòng…</span>
      <div className="h-28 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)]" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-20 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)]" />
        ))}
      </div>
      <div className="h-64 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)]" />
    </div>
  );
}

async function AdminRoomDetailContent({
  admin,
  groupId,
}: {
  admin: AdminSession;
  groupId: string;
}) {
  const detail = await getAdminRoomDetail(admin.adminClient, groupId).catch(() => null);
  if (!detail) {
    notFound();
  }
  return <AdminRoomDetailClient initialDetail={detail} adminRole={admin.role} />;
}

export default async function AdminRoomDetailPage({
  params,
}: {
  params: Promise<{ groupId: string }>;
}) {
  const admin = await getVerifiedAdminSession();
  if (!admin) {
    notFound();
  }
  const { groupId } = await params;

  return (
    <Suspense fallback={<AdminRoomDetailSkeleton />}>
      <AdminRoomDetailContent admin={admin} groupId={groupId} />
    </Suspense>
  );
}


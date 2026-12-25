import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminRoomsClient } from "@/components/admin/AdminRoomsClient";
import { listAdminRooms } from "@/lib/data/admin";
import { type AdminSession, getVerifiedAdminSession } from "@/lib/security/admin-auth";

export const dynamic = "force-dynamic";

function AdminRoomsSkeleton() {
  return (
    <div role="status" aria-label="Đang tải danh sách phòng" className="space-y-4 animate-pulse">
      <span className="sr-only">Đang tải danh sách phòng…</span>
      <div className="space-y-3 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
        <div className="h-6 w-44 rounded bg-[var(--bg-subtle)]" />
        <div className="h-11 rounded-xl bg-[var(--bg-subtle)]" />
      </div>
      <div className="space-y-3 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
        {[0, 1, 2, 3].map((idx) => (
          <div key={idx} className="h-16 rounded-xl bg-[var(--bg-subtle)]" />
        ))}
      </div>
    </div>
  );
}

async function AdminRoomsContent({
  admin,
  initialStatus,
}: {
  admin: AdminSession;
  initialStatus: "all" | "active" | "expired" | "deleted";
}) {
  const initialPage = await listAdminRooms(admin.adminClient, {
    limit: 20,
    status: initialStatus,
  });
  return (
    <AdminRoomsClient
      initialPage={initialPage}
      adminRole={admin.role}
      initialStatus={initialStatus}
    />
  );
}

export default async function AdminRoomsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const admin = await getVerifiedAdminSession();
  if (!admin) {
    notFound();
  }
  const sp = await searchParams;
  const initialStatus =
    sp.status === "active" || sp.status === "expired" || sp.status === "deleted"
      ? sp.status
      : "all";

  return (
    <Suspense fallback={<AdminRoomsSkeleton />}>
      <AdminRoomsContent admin={admin} initialStatus={initialStatus} />
    </Suspense>
  );
}

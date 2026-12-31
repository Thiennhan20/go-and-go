import { notFound } from "next/navigation";
import { AdminUsersClient } from "@/components/admin/AdminUsersClient";
import { listAdminUsers } from "@/lib/data/admin";
import { getVerifiedAdminSession } from "@/lib/security/admin-auth";

export const dynamic = "force-dynamic";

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

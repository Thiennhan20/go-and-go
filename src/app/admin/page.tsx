import { notFound } from "next/navigation";
import { AdminOverviewClient } from "@/components/admin/AdminOverviewClient";
import { getAdminDashboardStats } from "@/lib/data/admin";
import { getVerifiedAdminSession } from "@/lib/security/admin-auth";

export const dynamic = "force-dynamic";

export default async function AdminOverviewPage() {
  const admin = await getVerifiedAdminSession();
  if (!admin) {
    notFound();
  }
  const stats = await getAdminDashboardStats(admin.adminClient, admin);
  return <AdminOverviewClient initialStats={stats} />;
}

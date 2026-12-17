import { notFound } from "next/navigation";
import { AdminAuditClient } from "@/components/admin/AdminAuditClient";
import { listAdminAuditLogs } from "@/lib/data/admin";
import { getVerifiedAdminSession } from "@/lib/security/admin-auth";

export const dynamic = "force-dynamic";

export default async function AdminAuditPage() {
  const admin = await getVerifiedAdminSession();
  if (!admin) {
    notFound();
  }

  const initialPage = await listAdminAuditLogs(admin.adminClient, { limit: 25 });
  return <AdminAuditClient initialPage={initialPage} />;
}


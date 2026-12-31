import { notFound } from "next/navigation";
import { AdminModerationClient } from "@/components/admin/AdminModerationClient";
import {
  type AdminModerationStatusFilter,
  listAdminComments,
  listAdminContentReports,
  listAdminPhotos,
} from "@/lib/data/admin";
import { getVerifiedAdminSession } from "@/lib/security/admin-auth";

export const dynamic = "force-dynamic";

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
  const initialTab =
    sp.tab === "comments"
      ? "comments"
      : sp.tab === "reports"
        ? "reports"
        : "photos";
  const initialStatus: AdminModerationStatusFilter =
    sp.status === "deleted" || sp.status === "all" ? sp.status : "active";
  const initialGroupId = typeof sp.groupId === "string" ? sp.groupId.trim() : "";
  const initialUserId = typeof sp.userId === "string" ? sp.userId.trim() : "";

  const filterOpts = {
    groupId: initialGroupId || null,
    userId: initialUserId || null,
    status: initialStatus,
  };
  const [photos, comments, reports] = await Promise.all([
    listAdminPhotos(admin.adminClient, { ...filterOpts, limit: 24 }),
    listAdminComments(admin.adminClient, { ...filterOpts, limit: 30 }),
    listAdminContentReports(admin.adminClient, { status: "open", limit: 24 }),
  ]);
  return (
    <AdminModerationClient
      initialPhotos={photos}
      initialComments={comments}
      initialReports={reports}
      adminRole={admin.role}
      initialTab={initialTab}
      initialStatus={initialStatus}
      initialGroupId={initialGroupId}
      initialUserId={initialUserId}
    />
  );
}

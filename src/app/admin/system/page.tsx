import { notFound } from "next/navigation";
import { AdminSystemClient } from "@/components/admin/AdminSystemClient";
import { getAdminDashboardStats, listAdminTeam } from "@/lib/data/admin";
import { getAppSettings } from "@/lib/data/app-settings";
import { getVerifiedAdminSession } from "@/lib/security/admin-auth";

export const dynamic = "force-dynamic";

export default async function AdminSystemPage() {
  const admin = await getVerifiedAdminSession();
  if (!admin) {
    notFound();
  }
  const [settings, team, stats] = await Promise.all([
    getAppSettings(admin.adminClient),
    listAdminTeam(admin.adminClient),
    getAdminDashboardStats(admin.adminClient, admin),
  ]);
  return (
    <AdminSystemClient
      initialSettings={settings}
      initialTeam={team}
      storageStats={{
        totalPhotos: stats.counts.totalPhotos,
        totalPhotoBytes: stats.counts.totalPhotoBytes,
        expiredRooms: stats.counts.expiredRooms,
      }}
      adminRole={admin.role}
      currentAdminId={admin.userId}
    />
  );
}

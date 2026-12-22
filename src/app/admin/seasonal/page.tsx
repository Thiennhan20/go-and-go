import { notFound } from "next/navigation";
import { AdminSeasonalStudioClient } from "@/components/admin/AdminSeasonalStudioClient";
import { getAdminSeasonalWorkspace } from "@/lib/data/seasonal";
import { getVerifiedAdminSession } from "@/lib/security/admin-auth";

export const dynamic = "force-dynamic";

export default async function AdminSeasonalPage() {
  const admin = await getVerifiedAdminSession();
  if (!admin) {
    notFound();
  }

  const workspace = await getAdminSeasonalWorkspace(admin.adminClient);
  return <AdminSeasonalStudioClient initialWorkspace={workspace} />;
}

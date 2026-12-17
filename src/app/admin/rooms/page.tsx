import { notFound } from "next/navigation";
import { AdminRoomsClient } from "@/components/admin/AdminRoomsClient";
import { listAdminRooms } from "@/lib/data/admin";
import { getVerifiedAdminSession } from "@/lib/security/admin-auth";

export const dynamic = "force-dynamic";

export default async function AdminRoomsPage() {
  const admin = await getVerifiedAdminSession();
  if (!admin) {
    notFound();
  }

  const initialPage = await listAdminRooms(admin.adminClient, { limit: 20 });
  return <AdminRoomsClient initialPage={initialPage} />;
}


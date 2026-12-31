import { notFound } from "next/navigation";
import { AdminRoomsClient } from "@/components/admin/AdminRoomsClient";
import { listAdminRooms } from "@/lib/data/admin";
import { getVerifiedAdminSession } from "@/lib/security/admin-auth";

export const dynamic = "force-dynamic";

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

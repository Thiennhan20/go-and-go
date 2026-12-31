import { notFound } from "next/navigation";
import { AdminRoomDetailClient } from "@/components/admin/AdminRoomDetailClient";
import { getAdminRoomDetail } from "@/lib/data/admin";
import { getVerifiedAdminSession } from "@/lib/security/admin-auth";

export const dynamic = "force-dynamic";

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
  const detail = await getAdminRoomDetail(admin.adminClient, groupId).catch(() => null);
  if (!detail) {
    notFound();
  }
  return <AdminRoomDetailClient initialDetail={detail} adminRole={admin.role} />;
}

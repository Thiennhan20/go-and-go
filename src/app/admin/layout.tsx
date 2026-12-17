import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdminShell } from "@/components/admin/AdminShell";
import { getVerifiedAdminSession } from "@/lib/security/admin-auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Quản trị hệ thống",
  robots: {
    index: false,
    follow: false,
  },
};

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const admin = await getVerifiedAdminSession();
  if (!admin) {
    notFound();
  }

  return (
    <AdminShell
      admin={{
        userId: admin.userId,
        email: admin.email,
        displayName: admin.displayName,
        role: admin.role,
      }}
    >
      {children}
    </AdminShell>
  );
}


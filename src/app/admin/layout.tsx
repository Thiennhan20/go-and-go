import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdminShell } from "@/components/admin/AdminShell";
import { getVerifiedAdminSession } from "@/lib/security/admin-auth";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const admin = await getVerifiedAdminSession();
  if (!admin) {
    return {
      title: "Không tìm thấy trang",
      robots: {
        index: false,
        follow: false,
      },
    };
  }
  return {
    title: "Quản trị hệ thống",
    robots: {
      index: false,
      follow: false,
    },
  };
}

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
        avatarUrl: admin.avatarUrl,
        hasCustomAvatar: admin.hasCustomAvatar,
        hasDefaultAvatar: admin.hasDefaultAvatar,
        authProvider: admin.authProvider,
        createdAt: admin.createdAt,
        role: admin.role,
      }}
    >
      {children}
    </AdminShell>
  );
}

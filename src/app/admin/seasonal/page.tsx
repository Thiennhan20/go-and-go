import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminSeasonalStudioClient } from "@/components/admin/AdminSeasonalStudioClient";
import { getAdminSeasonalWorkspace } from "@/lib/data/seasonal";
import { type AdminSession, getVerifiedAdminSession } from "@/lib/security/admin-auth";

export const dynamic = "force-dynamic";

function AdminSeasonalSkeleton() {
  return (
    <div role="status" aria-label="Đang tải AI Studio mùa lễ" className="space-y-5 animate-pulse">
      <span className="sr-only">Đang tải AI Studio mùa lễ…</span>
      <div className="space-y-3 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
        <div className="h-6 w-56 rounded bg-[var(--bg-subtle)]" />
        <div className="h-4 w-80 max-w-full rounded bg-[var(--bg-subtle)]" />
        <div className="flex flex-wrap gap-2">
          <div className="h-7 w-28 rounded-full bg-[var(--bg-subtle)]" />
          <div className="h-7 w-32 rounded-full bg-[var(--bg-subtle)]" />
          <div className="h-7 w-24 rounded-full bg-[var(--bg-subtle)]" />
        </div>
      </div>
      <div className="grid gap-5 lg:grid-cols-[300px_1fr]">
        <div className="space-y-2 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-3.5">
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="h-14 rounded-xl bg-[var(--bg-subtle)]" />
          ))}
        </div>
        <div className="space-y-4 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
          <div className="h-52 rounded-xl bg-[var(--bg-subtle)]" />
          <div className="h-32 rounded-xl bg-[var(--bg-subtle)]" />
        </div>
      </div>
    </div>
  );
}

async function AdminSeasonalContent({ admin }: { admin: AdminSession }) {
  const workspace = await getAdminSeasonalWorkspace(admin.adminClient);
  return <AdminSeasonalStudioClient initialWorkspace={workspace} />;
}

export default async function AdminSeasonalPage() {
  const admin = await getVerifiedAdminSession();
  if (!admin) {
    notFound();
  }

  return (
    <Suspense fallback={<AdminSeasonalSkeleton />}>
      <AdminSeasonalContent admin={admin} />
    </Suspense>
  );
}

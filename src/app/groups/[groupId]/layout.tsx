import { ArrowLeft, Lock } from "lucide-react";
import Link from "next/link";
import { AppShell } from "@/components/shell/AppShell";
import { getPageRepository } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function GroupLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ groupId: string }>;
}) {
  const { groupId } = await params;
  const repo = getPageRepository();
  const [profile, myGroups, room] = await Promise.all([
    repo.getCurrentProfile().catch(() => null),
    repo.listMyGroupSwitcher().catch(() => []),
    repo.getGroupHeader(groupId).catch(() => null),
  ]);

  if (!room) {
    return (
      <div className="min-h-dvh bg-[var(--bg-paper)] px-4 py-12 text-[var(--ink-primary)]">
        <div className="mx-auto max-w-md rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-6 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--bg-subtle)] text-[var(--ink-primary)]">
            <Lock className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="text-xl font-bold">Phòng riêng tư</h1>
          <p className="text-sm text-[var(--ink-secondary)]">
            Đây là phòng riêng tư. Chỉ thành viên được mời qua link mới có thể xem hoạt động và ảnh
            bên trong phòng.
          </p>
          <div className="flex flex-wrap justify-center gap-2 pt-2">
            <Link
              href="/"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-4 text-sm font-semibold hover:bg-[var(--bg-subtle)]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Về phòng chờ</span>
            </Link>
            {!profile && (
              <Link
                href={`/login?next=${encodeURIComponent(`/groups/${groupId}/today`)}`}
                className="inline-flex min-h-11 items-center rounded-xl bg-[var(--accent-brick)] px-5 text-sm font-semibold text-white hover:bg-[var(--accent-brick-hover)]"
              >
                Đăng nhập để kiểm tra
              </Link>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <AppShell groupId={groupId} groupName={room.name} myGroups={profile ? myGroups : []} profile={profile}>
      {children}
    </AppShell>
  );
}

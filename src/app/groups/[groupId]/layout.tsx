import { AlertTriangle, ArrowLeft, Lock, LogIn, SearchX } from "lucide-react";
import Link from "next/link";
import { PrivateRoomGate } from "@/components/rooms/PrivateRoomPasswordModal";
import { AppShell } from "@/components/shell/AppShell";
import { GlobalNoticeBanner } from "@/components/shell/GlobalNoticeBanner";
import { MaintenanceScreen } from "@/components/shell/MaintenanceScreen";
import { getPageRepository } from "@/lib/data";
import { getMaintenanceGateState } from "@/lib/data/app-settings";

export const dynamic = "force-dynamic";

export default async function GroupLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ groupId: string }>;
}) {
  const { blocked, isAdminBypass, settings } = await getMaintenanceGateState();
  if (blocked) {
    return <MaintenanceScreen message={settings.maintenanceMessage} />;
  }

  const maintenanceBanner = isAdminBypass ? (
    <GlobalNoticeBanner
      text="Chế độ bảo trì đang bật — chỉ quản trị viên thấy nội dung này."
      tone="warning"
      dismissible={false}
      adminHref="/admin/system"
    />
  ) : settings.globalNoticeEnabled && settings.globalNoticeText.trim() ? (
    <GlobalNoticeBanner
      text={settings.globalNoticeText}
      tone={settings.globalNoticeTone}
    />
  ) : null;

  const { groupId } = await params;
  const repo = getPageRepository();

  let previewError = false;
  const [profile, preview] = await Promise.all([
    repo.getCurrentProfile().catch(() => null),
    repo.getGroupAccessPreview(groupId).catch((err) => {
      console.error("[GROUP_LAYOUT_PREVIEW_ERROR]", err);
      previewError = true;
      return null;
    }),
  ]);

  if (previewError) {
    return (
      <div className="min-h-dvh bg-[var(--bg-paper)] px-4 py-12 text-[var(--ink-primary)]">
        <div className="mx-auto max-w-md rounded-2xl border border-[var(--status-danger)]/30 bg-[var(--bg-surface)] p-6 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--status-danger-soft)] text-[var(--status-danger)]">
            <AlertTriangle className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="text-xl font-bold">Không thể tải thông tin phòng</h1>
          <p className="text-sm text-[var(--ink-secondary)]">
            Kết nối dữ liệu tạm thời gặp sự cố. Vui lòng thử tải lại trang sau ít giây.
          </p>
          <div className="flex flex-wrap justify-center gap-2 pt-2">
            <Link
              href={`/groups/${groupId}/today`}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[var(--accent-brick-solid)] px-4 text-sm font-semibold text-white hover:bg-[var(--accent-brick-solid-hover)]"
            >
              <span>Thử lại</span>
            </Link>
            <Link
              href="/"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-4 text-sm font-semibold hover:bg-[var(--bg-subtle)]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Về phòng chờ</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (!preview) {
    return (
      <div className="min-h-dvh bg-[var(--bg-paper)] px-4 py-12 text-[var(--ink-primary)]">
        <div className="mx-auto max-w-md rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-6 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--bg-subtle)] text-[var(--ink-primary)]">
            <SearchX className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="text-xl font-bold">Không tìm thấy phòng</h1>
          <p className="text-sm text-[var(--ink-secondary)]">
            Phòng này không tồn tại hoặc đã bị xóa.
          </p>
          <div className="flex justify-center pt-2">
            <Link
              href="/"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-4 text-sm font-semibold hover:bg-[var(--bg-subtle)]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Về phòng chờ</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (preview.status === "closed_expired") {
    return (
      <>
        {maintenanceBanner}
        <div className="min-h-dvh bg-[var(--bg-paper)] px-4 py-12 text-[var(--ink-primary)]">
          <div className="mx-auto max-w-md rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-6 text-center space-y-4">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--bg-subtle)] text-[var(--ink-primary)]">
              <Lock className="h-6 w-6" aria-hidden="true" />
            </div>
            <h1 className="text-xl font-bold">Phòng đã đóng trên sảnh công khai</h1>
            <p className="text-sm text-[var(--ink-secondary)]">
              Chỉ thành viên đã tham gia hoặc người nhận được link mời từ chủ phòng mới có thể vào
              phòng này.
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
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[var(--accent-brick-solid)] px-4 text-sm font-semibold text-white hover:bg-[var(--accent-brick-solid-hover)]"
                >
                  <LogIn className="h-4 w-4" aria-hidden="true" />
                  <span>Đăng nhập</span>
                </Link>
              )}
            </div>
          </div>
        </div>
      </>
    );
  }

  if (preview.status === "locked_private") {
    return (
      <>
        {maintenanceBanner}
        <PrivateRoomGate preview={preview} profile={profile} />
      </>
    );
  }

  return (
    <>
      {maintenanceBanner}
      <AppShell
        groupId={groupId}
        groupName={preview.name}
        isOwner={preview.isOwner}
        profile={profile}
      >
        {children}
      </AppShell>
    </>
  );
}

import { Suspense } from "react";
import { GlobalNoticeBanner } from "@/components/shell/GlobalNoticeBanner";
import { MainProfileHydrator } from "@/components/shell/MainProfileContext";
import { MainShell } from "@/components/shell/MainShell";
import { MaintenanceScreen } from "@/components/shell/MaintenanceScreen";
import { SeasonalHydrator } from "@/components/theme/ThemeProvider";
import { getPageRepository } from "@/lib/data";
import { getMaintenanceGateState } from "@/lib/data/app-settings";
import { getRequestActiveSeasonalPayload } from "@/lib/data/seasonal";

async function MainProfileSync() {
  const profile = await getPageRepository()
    .getCurrentProfile()
    .catch(() => null);
  return <MainProfileHydrator initialProfile={profile} />;
}

export default async function MainLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [{ blocked, isAdminBypass, settings }, seasonal] = await Promise.all([
    getMaintenanceGateState(),
    getRequestActiveSeasonalPayload().catch(() => null),
  ]);
  if (blocked) {
    return <MaintenanceScreen message={settings.maintenanceMessage} />;
  }

  let topBanner: React.ReactNode = null;
  if (isAdminBypass) {
    topBanner = (
      <GlobalNoticeBanner
        text="Chế độ bảo trì đang bật — chỉ quản trị viên thấy nội dung này."
        tone="warning"
        dismissible={false}
        adminHref="/admin/system"
      />
    );
  } else if (settings.globalNoticeEnabled && settings.globalNoticeText.trim()) {
    topBanner = (
      <GlobalNoticeBanner
        text={settings.globalNoticeText}
        tone={settings.globalNoticeTone}
      />
    );
  }

  return (
    <>
      <SeasonalHydrator initialSeasonal={seasonal} />
      <MainShell
        topBanner={topBanner}
        profileSync={
          <Suspense fallback={null}>
            <MainProfileSync />
          </Suspense>
        }
      >
        {children}
      </MainShell>
    </>
  );
}


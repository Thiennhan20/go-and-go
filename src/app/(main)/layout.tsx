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
  const [profile, seasonal] = await Promise.all([
    getPageRepository()
      .getCurrentProfile()
      .catch(() => null),
    getRequestActiveSeasonalPayload(),
  ]);
  return (
    <>
      <MainProfileHydrator initialProfile={profile} />
      <SeasonalHydrator initialSeasonal={seasonal} />
    </>
  );
}

export default async function MainLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const { blocked, isAdminBypass, settings } = await getMaintenanceGateState();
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
  );
}


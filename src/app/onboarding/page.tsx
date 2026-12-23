import { redirect } from "next/navigation";
import { OnboardingClient } from "@/components/onboarding/OnboardingClient";
import { GlobalNoticeBanner } from "@/components/shell/GlobalNoticeBanner";
import { MaintenanceScreen } from "@/components/shell/MaintenanceScreen";
import { getPageRepository } from "@/lib/data";
import { getMaintenanceGateState } from "@/lib/data/app-settings";
import { sanitizeInternalNextPath } from "@/lib/security/http";

export const dynamic = "force-dynamic";

function resolveOnboardingNextPath(raw: string | string[] | undefined): string | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value) return null;
  const sanitized = sanitizeInternalNextPath(value);
  return sanitized === "/" || sanitized === "/onboarding" ? null : sanitized;
}

export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const { blocked, isAdminBypass, settings } = await getMaintenanceGateState();
  if (blocked) {
    return <MaintenanceScreen message={settings.maintenanceMessage} />;
  }

  const resolvedParams = await searchParams;
  const nextPath = resolveOnboardingNextPath(resolvedParams.next);
  const repo = getPageRepository();
  const profile = await repo.getCurrentProfile();
  if (!profile) {
    redirect(
      nextPath
        ? `/login?next=${encodeURIComponent(`/onboarding?next=${encodeURIComponent(nextPath)}`)}`
        : "/login?next=/onboarding",
    );
  }
  const groupsPage = await repo.listMyGroupsPage({ limit: 12 });
  return (
    <>
      {isAdminBypass && (
        <GlobalNoticeBanner
          text="Chế độ bảo trì đang bật — chỉ quản trị viên thấy nội dung này."
          tone="warning"
          dismissible={false}
          adminHref="/admin/system"
        />
      )}
      <OnboardingClient
        profile={profile}
        existingGroups={groupsPage.items}
        nextPath={nextPath}
      />
    </>
  );
}


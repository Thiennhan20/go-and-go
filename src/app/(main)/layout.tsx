import { Suspense } from "react";
import { MainProfileHydrator } from "@/components/shell/MainProfileContext";
import { MainShell } from "@/components/shell/MainShell";
import { SeasonalHydrator } from "@/components/theme/ThemeProvider";
import { getPageRepository } from "@/lib/data";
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

export default function MainLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <MainShell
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


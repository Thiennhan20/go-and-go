import { Suspense } from "react";
import { MainProfileHydrator } from "@/components/shell/MainProfileContext";
import { MainShell } from "@/components/shell/MainShell";
import { getPageRepository } from "@/lib/data";

async function MainProfileSync() {
  const profile = await getPageRepository()
    .getCurrentProfile()
    .catch(() => null);
  return <MainProfileHydrator initialProfile={profile} />;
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


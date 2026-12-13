import { redirect } from "next/navigation";
import { OnboardingClient } from "@/components/onboarding/OnboardingClient";
import { getRepository } from "@/lib/data";

export const dynamic = "force-dynamic";

function sanitizeNextPath(raw: string | string[] | undefined): string | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed === "/onboarding") {
    return null;
  }
  return trimmed;
}

export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const resolvedParams = await searchParams;
  const nextPath = sanitizeNextPath(resolvedParams.next);
  const repo = getRepository();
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
    <OnboardingClient
      profile={profile}
      existingGroups={groupsPage.items}
      nextPath={nextPath}
    />
  );
}


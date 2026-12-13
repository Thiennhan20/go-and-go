import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ExploreClient } from "@/components/explore/ExploreClient";
import { ExploreTabSkeleton } from "@/components/shell/Skeletons";
import { getPageRepository } from "@/lib/data";
import { getGoogleMapsPublicKey } from "@/lib/env";

export const dynamic = "force-dynamic";

async function ExploreDataLoader({ groupId }: { groupId: string }) {
  const repo = getPageRepository();
  const [todayData, savedPlaces] = await Promise.all([
    repo.getTodayPoll(groupId),
    repo.listGroupPlaces(groupId).catch(() => []),
  ]);

  if (!todayData.isMember) {
    redirect(`/groups/${groupId}/today`);
  }

  return (
    <ExploreClient
      groupId={groupId}
      group={todayData.group}
      myRole={todayData.myRole}
      isMember={todayData.isMember}
      isAuthenticated={todayData.isAuthenticated}
      googleMapsPublicKey={getGoogleMapsPublicKey()}
      initialPollDetail={todayData.pollDetail}
      initialSavedPlaces={savedPlaces}
    />
  );
}

export default async function GroupExplorePage({
  params,
}: {
  params: Promise<{ groupId: string }>;
}) {
  const { groupId } = await params;

  return (
    <Suspense fallback={<ExploreTabSkeleton />}>
      <ExploreDataLoader groupId={groupId} />
    </Suspense>
  );
}

import { redirect } from "next/navigation";
import { ExploreClient } from "@/components/explore/ExploreClient";
import { getPageRepository } from "@/lib/data";
import { getGoogleMapsPublicKey } from "@/lib/env";

export const dynamic = "force-dynamic";

export default async function GroupExplorePage({
  params,
}: {
  params: Promise<{ groupId: string }>;
}) {
  const { groupId } = await params;
  const repo = getPageRepository();
  const todayData = await repo.getTodayPoll(groupId);
  if (!todayData.isMember) {
    redirect(`/groups/${groupId}/today`);
  }
  const savedPlaces = await repo.listGroupPlaces(groupId);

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

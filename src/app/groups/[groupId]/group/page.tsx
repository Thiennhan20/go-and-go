import { Suspense } from "react";
import { GroupClient } from "@/components/group-overview/GroupClient";
import { GroupOverviewTabSkeleton } from "@/components/shell/Skeletons";
import { getPageRepository } from "@/lib/data";
import { getSiteUrl } from "@/lib/env";

export const dynamic = "force-dynamic";

async function GroupOverviewDataLoader({ groupId }: { groupId: string }) {
  const repo = getPageRepository();
  const [profile, overview] = await Promise.all([
    repo.getCurrentProfile(),
    repo.getGroupOverview(groupId),
  ]);

  return (
    <GroupClient
      groupId={groupId}
      siteUrl={getSiteUrl()}
      profile={profile}
      initialOverview={overview}
    />
  );
}

export default async function GroupOverviewPage({
  params,
}: {
  params: Promise<{ groupId: string }>;
}) {
  const { groupId } = await params;

  return (
    <Suspense fallback={<GroupOverviewTabSkeleton />}>
      <GroupOverviewDataLoader groupId={groupId} />
    </Suspense>
  );
}

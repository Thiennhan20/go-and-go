import { GroupClient } from "@/components/group-overview/GroupClient";
import { getPageRepository } from "@/lib/data";
import { getSiteUrl } from "@/lib/env";

export const dynamic = "force-dynamic";

export default async function GroupOverviewPage({
  params,
}: {
  params: Promise<{ groupId: string }>;
}) {
  const { groupId } = await params;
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

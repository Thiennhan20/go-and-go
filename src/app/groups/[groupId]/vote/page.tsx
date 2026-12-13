import { Suspense } from "react";
import { VoteTabSkeleton } from "@/components/shell/Skeletons";
import { VoteClient } from "@/components/vote/VoteClient";
import { getPageRepository } from "@/lib/data";

export const dynamic = "force-dynamic";

async function VoteDataLoader({
  groupId,
  pollId,
}: {
  groupId: string;
  pollId?: string;
}) {
  const repo = getPageRepository();
  const [todayData, viewingPollDetail] = await Promise.all([
    repo.getTodayPoll(groupId),
    pollId ? repo.getPollDetail(groupId, pollId).catch(() => null) : Promise.resolve(null),
  ]);

  return (
    <VoteClient
      groupId={groupId}
      initialData={todayData}
      viewingPollDetail={todayData.isMember ? viewingPollDetail : null}
    />
  );
}

export default async function GroupVotePage({
  params,
  searchParams,
}: {
  params: Promise<{ groupId: string }>;
  searchParams: Promise<{ pollId?: string }>;
}) {
  const { groupId } = await params;
  const { pollId } = await searchParams;

  return (
    <Suspense fallback={<VoteTabSkeleton />}>
      <VoteDataLoader groupId={groupId} pollId={pollId} />
    </Suspense>
  );
}

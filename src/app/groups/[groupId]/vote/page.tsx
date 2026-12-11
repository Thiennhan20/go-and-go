import { VoteClient } from "@/components/vote/VoteClient";
import { getPageRepository } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function GroupVotePage({
  params,
  searchParams,
}: {
  params: Promise<{ groupId: string }>;
  searchParams: Promise<{ pollId?: string }>;
}) {
  const { groupId } = await params;
  const { pollId } = await searchParams;

  const repo = getPageRepository();
  const todayData = await repo.getTodayPoll(groupId);
  const viewingPollDetail =
    todayData.isMember && pollId
      ? await repo.getPollDetail(groupId, pollId).catch(() => null)
      : null;

  return (
    <VoteClient
      groupId={groupId}
      initialData={todayData}
      viewingPollDetail={viewingPollDetail}
    />
  );
}


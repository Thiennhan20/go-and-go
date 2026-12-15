import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function GroupVoteRedirectPage({
  params,
}: {
  params: Promise<{ groupId: string }>;
}) {
  const { groupId } = await params;
  redirect(`/groups/${groupId}/today#room-poll`);
}

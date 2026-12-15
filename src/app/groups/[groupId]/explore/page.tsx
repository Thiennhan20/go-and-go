import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function GroupExploreRedirectPage({
  params,
}: {
  params: Promise<{ groupId: string }>;
}) {
  const { groupId } = await params;
  redirect(`/groups/${groupId}/today`);
}

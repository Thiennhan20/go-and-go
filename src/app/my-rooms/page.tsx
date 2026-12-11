import { MyRoomsClient } from "@/components/rooms/MyRoomsClient";
import { getPageRepository } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function MyRoomsPage() {
  const repo = getPageRepository();
  const [profile, groups] = await Promise.all([
    repo.getCurrentProfile().catch(() => null),
    repo.listMyGroups().catch(() => []),
  ]);

  return <MyRoomsClient initialProfile={profile} initialGroups={profile ? groups : []} />;
}

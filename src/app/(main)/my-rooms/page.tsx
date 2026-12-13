import { Suspense } from "react";
import { MyRoomsClient } from "@/components/rooms/MyRoomsClient";
import { MyRoomsPageFallback } from "@/components/shell/Skeletons";
import { getPageRepository } from "@/lib/data";

export const dynamic = "force-dynamic";

async function MyRoomsDataLoader() {
  const repo = getPageRepository();
  const profile = await repo.getCurrentProfile().catch(() => null);
  const page = profile
    ? await repo
        .listMyGroupsPage({ limit: 12 })
        .catch(() => ({ items: [], nextCursor: null, hasMore: false }))
    : { items: [], nextCursor: null, hasMore: false };

  return (
    <MyRoomsClient
      initialProfile={profile}
      initialGroups={page.items}
      initialNextCursor={page.nextCursor}
      initialHasMore={page.hasMore}
    />
  );
}

export default function MyRoomsPage() {
  return (
    <Suspense fallback={<MyRoomsPageFallback />}>
      <MyRoomsDataLoader />
    </Suspense>
  );
}

import { Suspense } from "react";
import { LobbyClient } from "@/components/lobby/LobbyClient";
import { LobbyPageFallback } from "@/components/shell/Skeletons";
import { getPageRepository } from "@/lib/data";
import { getRequestActiveSeasonalPayload } from "@/lib/data/seasonal";
import { isR2Configured, isSupabaseConfigured } from "@/lib/env";

export const dynamic = "force-dynamic";

async function LobbyDataLoader() {
  const repo = getPageRepository();
  const [page, initialSeasonal] = await Promise.all([
    repo
      .listLobbyRoomsPage({ limit: 8 })
      .catch(() => ({ items: [], nextCursor: null, hasMore: false })),
    getRequestActiveSeasonalPayload(),
  ]);

  return (
    <LobbyClient
      initialRooms={page.items}
      initialNextCursor={page.nextCursor}
      initialHasMore={page.hasMore}
      serviceReady={isSupabaseConfigured() && isR2Configured()}
      initialSeasonal={initialSeasonal}
    />
  );
}

export default function HomePage() {
  return (
    <Suspense fallback={<LobbyPageFallback />}>
      <LobbyDataLoader />
    </Suspense>
  );
}

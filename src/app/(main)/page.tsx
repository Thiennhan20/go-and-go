import { Suspense } from "react";
import { LobbyClient } from "@/components/lobby/LobbyClient";
import { LobbyPageFallback } from "@/components/shell/Skeletons";
import { getPageRepository } from "@/lib/data";
import { isR2Configured, isSupabaseConfigured } from "@/lib/env";

export const dynamic = "force-dynamic";

async function LobbyDataLoader() {
  const repo = getPageRepository();
  const page = await repo
    .listLobbyRoomsPage({ limit: 8 })
    .catch(() => ({ items: [], nextCursor: null, hasMore: false }));

  return (
    <LobbyClient
      initialRooms={page.items}
      initialNextCursor={page.nextCursor}
      initialHasMore={page.hasMore}
      supabaseConfigured={isSupabaseConfigured()}
      r2Configured={isR2Configured()}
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

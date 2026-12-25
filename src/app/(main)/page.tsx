import { cookies } from "next/headers";
import { Suspense } from "react";
import { LobbyClient } from "@/components/lobby/LobbyClient";
import { LobbyPageFallback } from "@/components/shell/Skeletons";
import { getPageRepository } from "@/lib/data";
import { getRequestActiveSeasonalPayload } from "@/lib/data/seasonal";
import { isR2Configured, isSupabaseConfigured } from "@/lib/env";
import {
  buildSeasonalBannerEventKey,
  SEASONAL_BANNER_DISMISSED_COOKIE,
} from "@/lib/seasonal/schema";

export const dynamic = "force-dynamic";

async function LobbyDataLoader() {
  const repo = getPageRepository();
  let initialError: string | null = null;

  const [page, initialSeasonal, cookieStore] = await Promise.all([
    repo.listLobbyRoomsPage({ limit: 8 }).catch((err) => {
      console.error("[LOBBY_SSR_ERROR]", err);
      initialError = "Không thể tải danh sách phòng lúc này. Vui lòng thử lại.";
      return { items: [], nextCursor: null, hasMore: false };
    }),
    getRequestActiveSeasonalPayload().catch(() => null),
    cookies(),
  ]);

  const dismissedVal = cookieStore.get(SEASONAL_BANNER_DISMISSED_COOKIE)?.value ?? "";
  const activeEventKey = initialSeasonal?.active
    ? buildSeasonalBannerEventKey(initialSeasonal.eventId, initialSeasonal.revisionId)
    : null;
  const initialBannerDismissed = Boolean(activeEventKey && dismissedVal === activeEventKey);

  return (
    <LobbyClient
      initialRooms={page.items}
      initialNextCursor={page.nextCursor}
      initialHasMore={page.hasMore}
      initialError={initialError}
      serviceReady={isSupabaseConfigured() && isR2Configured()}
      initialSeasonal={initialSeasonal}
      initialBannerDismissed={initialBannerDismissed}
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

import { Suspense } from "react";
import { FeedClient } from "@/components/feed/FeedClient";
import { FeedGridSkeleton } from "@/components/shell/Skeletons";
import { getPageRepository } from "@/lib/data";

export const dynamic = "force-dynamic";

async function FeedDataLoader() {
  const repo = getPageRepository();
  let initialError: string | null = null;
  const page = await repo.listPublicPhotoFeedPage({ limit: 12 }).catch((err) => {
    console.error("[FEED_SSR_ERROR]", err);
    initialError = "Không thể tải bảng ảnh vui chơi lúc này. Vui lòng thử lại.";
    return { items: [], nextCursor: null, hasMore: false };
  });

  return (
    <FeedClient
      initialItems={page.items}
      initialNextCursor={page.nextCursor}
      initialHasMore={page.hasMore}
      initialError={initialError}
    />
  );
}

export default function PublicFeedPage() {
  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
        <h1 className="text-2xl font-bold tracking-[-0.02em]">Ảnh vui chơi &amp; định vị</h1>
        <p className="mt-1 text-sm text-[var(--ink-secondary)]">
          Khoảnh khắc ăn uống, cà phê và tụ tập kèm địa điểm được chia sẻ từ các phòng công khai.
        </p>
      </section>

      <Suspense fallback={<FeedGridSkeleton count={6} />}>
        <FeedDataLoader />
      </Suspense>
    </div>
  );
}

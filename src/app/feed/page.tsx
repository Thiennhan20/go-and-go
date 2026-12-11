import { FeedClient } from "@/components/feed/FeedClient";
import { getPageRepository } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function PublicFeedPage() {
  const repo = getPageRepository();
  const [items, profile] = await Promise.all([
    repo.listPublicPhotoFeed().catch(() => []),
    repo.getCurrentProfile().catch(() => null),
  ]);

  return <FeedClient initialItems={items} initialProfile={profile} />;
}

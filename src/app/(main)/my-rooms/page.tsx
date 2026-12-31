import { MyRoomsClient } from "@/components/rooms/MyRoomsClient";
import { getPageRepository } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function MyRoomsPage() {
  const repo = getPageRepository();
  let initialError: string | null = null;
  let profile = null;

  try {
    profile = await repo.getCurrentProfile();
  } catch (err) {
    console.error("[MY_ROOMS_PROFILE_SSR_ERROR]", err);
    initialError = "Không thể kiểm tra phiên đăng nhập lúc này. Vui lòng thử lại.";
  }

  const page = profile
    ? await repo.listMyGroupsPage({ limit: 12 }).catch((err) => {
        console.error("[MY_ROOMS_LIST_SSR_ERROR]", err);
        initialError = "Không thể tải danh sách phòng của bạn. Vui lòng thử lại.";
        return { items: [], nextCursor: null, hasMore: false };
      })
    : { items: [], nextCursor: null, hasMore: false };

  return (
    <MyRoomsClient
      initialProfile={profile}
      initialGroups={page.items}
      initialNextCursor={page.nextCursor}
      initialHasMore={page.hasMore}
      initialError={initialError}
    />
  );
}

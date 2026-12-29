import type { Metadata } from "next";
import { Suspense } from "react";
import { RoomHubClient } from "@/components/room-hub/RoomHubClient";
import { RoomHubSkeleton } from "@/components/shell/Skeletons";
import { getPageRepository } from "@/lib/data";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ groupId: string }>;
}): Promise<Metadata> {
  const { groupId } = await params;
  try {
    const preview = await getPageRepository().getGroupAccessPreview(groupId);
    if (!preview || preview.status === "closed_expired") {
      throw new Error("NOT_FOUND");
    }
    const roomName = preview.name;
    const description = `Tham gia phòng ${roomName} trên Đi Đâu Đây để xem địa điểm, album ảnh và trò chuyện cùng mọi người.`;
    return {
      title: roomName,
      description,
      openGraph: {
        title: `${roomName} | Đi Đâu Đây`,
        description,
        images: [{ url: "/og/og-default.png", width: 1200, height: 630, alt: roomName }],
      },
      twitter: {
        card: "summary_large_image",
        title: `${roomName} | Đi Đâu Đây`,
        description,
        images: ["/og/og-default.png"],
      },
    };
  } catch {
    return {
      title: "Phòng chia sẻ ảnh 24h",
      description: "Phòng chia sẻ ảnh và trò chuyện trên Đi Đâu Đây.",
      openGraph: {
        title: "Phòng chia sẻ ảnh 24h | Đi Đâu Đây",
        description: "Phòng chia sẻ ảnh và trò chuyện trên Đi Đâu Đây.",
        images: [{ url: "/og/og-default.png", width: 1200, height: 630, alt: "Đi Đâu Đây" }],
      },
      twitter: {
        card: "summary_large_image",
        title: "Phòng chia sẻ ảnh 24h | Đi Đâu Đây",
        description: "Phòng chia sẻ ảnh và trò chuyện trên Đi Đâu Đây.",
        images: ["/og/og-default.png"],
      },
    };
  }
}

async function RoomHubDataLoader({ groupId }: { groupId: string }) {
  const roomData = await getPageRepository().getRoomHub(groupId);
  return <RoomHubClient groupId={groupId} initialData={roomData} />;
}

export default async function GroupTodayPage({
  params,
}: {
  params: Promise<{ groupId: string }>;
}) {
  const { groupId } = await params;

  return (
    <Suspense fallback={<RoomHubSkeleton />}>
      <RoomHubDataLoader groupId={groupId} />
    </Suspense>
  );
}

import type { Metadata } from "next";
import { redirect } from "next/navigation";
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
    if (!preview) {
      throw new Error("NOT_FOUND");
    }
    const roomName = preview.name;
    const description =
      preview.description ||
      `Tham gia phòng ${roomName} trên Đi Đâu Đây để xem địa điểm, album ảnh và trò chuyện cùng mọi người.`;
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
      title: "Phòng hẹn 24h",
      description: "Phòng hẹn 24 giờ trên Đi Đâu Đây.",
      openGraph: {
        title: "Phòng hẹn 24h | Đi Đâu Đây",
        description: "Phòng hẹn 24 giờ trên Đi Đâu Đây.",
        images: [{ url: "/og/og-default.png", width: 1200, height: 630, alt: "Đi Đâu Đây" }],
      },
      twitter: {
        card: "summary_large_image",
        title: "Phòng hẹn 24h | Đi Đâu Đây",
        description: "Phòng hẹn 24 giờ trên Đi Đâu Đây.",
        images: ["/og/og-default.png"],
      },
    };
  }
}

async function TodayDataLoader({ groupId }: { groupId: string }) {
  const todayData = await getPageRepository().getTodayPoll(groupId);
  return <RoomHubClient groupId={groupId} initialData={todayData} />;
}

export default async function GroupTodayPage({
  params,
  searchParams,
}: {
  params: Promise<{ groupId: string }>;
  searchParams: Promise<{ pollId?: string }>;
}) {
  const { groupId } = await params;
  const { pollId } = await searchParams;
  if (pollId) {
    redirect(`/groups/${groupId}/vote?pollId=${encodeURIComponent(pollId)}`);
  }

  return (
    <Suspense fallback={<RoomHubSkeleton />}>
      <TodayDataLoader groupId={groupId} />
    </Suspense>
  );
}

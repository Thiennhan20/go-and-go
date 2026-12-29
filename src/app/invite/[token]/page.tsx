import type { Metadata } from "next";
import { InviteClient } from "@/components/invite/InviteClient";
import { GlobalNoticeBanner } from "@/components/shell/GlobalNoticeBanner";
import { MaintenanceScreen } from "@/components/shell/MaintenanceScreen";
import { getRepository } from "@/lib/data";
import { getMaintenanceGateState } from "@/lib/data/app-settings";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ token: string }>;
}): Promise<Metadata> {
  const { token } = await params;
  try {
    const repo = getRepository();
    const preview = await repo.previewInvite(token);
    if (preview.status === "valid" && preview.groupName) {
      const title = `Mời tham gia phòng ${preview.groupName}`;
      const description = `${preview.memberCount ?? 1} thành viên đang chờ bạn trên Đi Đâu Đây. Mở link để tham gia phòng ngay!`;
      return {
        title,
        description,
        openGraph: {
          title: `${title} | Đi Đâu Đây`,
          description,
          images: [{ url: "/og/og-default.png", width: 1200, height: 630, alt: title }],
        },
        twitter: {
          card: "summary_large_image",
          title: `${title} | Đi Đâu Đây`,
          description,
          images: ["/og/og-default.png"],
        },
      };
    }
  } catch {
    // Trả metadata mặc định nếu link mời không hợp lệ hoặc đã hết hạn
  }

  return {
    title: "Lời mời tham gia phòng",
    description: "Mở link mời để tham gia phòng chia sẻ khoảnh khắc cùng bạn bè trên Đi Đâu Đây.",
    openGraph: {
      title: "Lời mời tham gia phòng | Đi Đâu Đây",
      description: "Mở link mời để tham gia phòng chia sẻ khoảnh khắc cùng bạn bè trên Đi Đâu Đây.",
      images: [{ url: "/og/og-default.png", width: 1200, height: 630, alt: "Đi Đâu Đây" }],
    },
    twitter: {
      card: "summary_large_image",
      title: "Lời mời tham gia phòng | Đi Đâu Đây",
      description: "Mở link mời để tham gia phòng chia sẻ khoảnh khắc cùng bạn bè trên Đi Đâu Đây.",
      images: ["/og/og-default.png"],
    },
  };
}

export default async function InvitePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { blocked, isAdminBypass, settings } = await getMaintenanceGateState();
  if (blocked) {
    return <MaintenanceScreen message={settings.maintenanceMessage} />;
  }

  const { token } = await params;
  const repo = getRepository();
  const [preview, profile] = await Promise.all([
    repo.previewInvite(token),
    repo.getCurrentProfile(),
  ]);

  return (
    <>
      {isAdminBypass && (
        <GlobalNoticeBanner
          text="Chế độ bảo trì đang bật — chỉ quản trị viên thấy nội dung này."
          tone="warning"
          dismissible={false}
          adminHref="/admin/system"
        />
      )}
      <InviteClient token={token} preview={preview} profile={profile} />
    </>
  );
}


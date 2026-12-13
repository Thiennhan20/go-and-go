import type { Metadata, Viewport } from "next";
import { Be_Vietnam_Pro } from "next/font/google";
import { PostHogProvider } from "@/components/analytics/PostHogProvider";
import { OfflineBanner } from "@/components/shell/OfflineBanner";
import { SeasonalOverlay } from "@/components/theme/SeasonalOverlay";
import { SeasonalSplash } from "@/components/theme/SeasonalSplash";
import { ThemeProvider } from "@/components/theme/ThemeProvider";
import { getPostHogPublicConfig } from "@/lib/env";
import { resolveScheduledSeason } from "@/lib/theme/seasonal";
import "./globals.css";

const beVietnamPro = Be_Vietnam_Pro({
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
  variable: "--font-be-vietnam-pro",
});

export const metadata: Metadata = {
  applicationName: "Đi Đâu Đây",
  title: {
    default: "Đi Đâu Đây — Phòng chờ ăn uống & vui chơi 24h",
    template: "%s | Đi Đâu Đây",
  },
  description:
    "Xem phòng chờ công khai và riêng tư cho mọi buổi trong ngày, tham gia bình chọn địa điểm, chốt kèo và chia sẻ ảnh kèm định vị trong 24 giờ.",
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "https://thiennhan.cv"),
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/icons/icon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon.ico", sizes: "any" },
    ],
    shortcut: ["/favicon.ico"],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Đi Đâu Đây",
  },
  openGraph: {
    type: "website",
    locale: "vi_VN",
    siteName: "Đi Đâu Đây",
    url: "/",
    title: "Đi Đâu Đây — Phòng chờ ăn uống & vui chơi 24h",
    description:
      "Mở phòng hẹn 24 giờ, tìm địa điểm, bình chọn kèo và chia sẻ ảnh kèm định vị cùng bạn bè.",
    images: [
      {
        url: "/og/og-default.png",
        width: 1200,
        height: 630,
        alt: "Đi Đâu Đây — Phòng chờ ăn uống & vui chơi 24h",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Đi Đâu Đây — Phòng chờ ăn uống & vui chơi 24h",
    description:
      "Mở phòng hẹn 24 giờ, tìm địa điểm, bình chọn kèo và chia sẻ ảnh kèm định vị cùng bạn bè.",
    images: ["/og/og-default.png"],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FAF6EE" },
    { media: "(prefers-color-scheme: dark)", color: "#171311" },
  ],
};

const THEME_INIT_SCRIPT = `(function(){try{var d=document.documentElement;var t=localStorage.getItem("go-and-go-theme");if(t!=="light"&&t!=="dark"){t=window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";}d.dataset.theme=t;d.style.colorScheme=t;var season=d.dataset.season||"none";if(season==="none"||sessionStorage.getItem("go-and-go-splash-seen:"+season)==="1"){d.dataset.splash="done";}else{d.dataset.splash="show";}}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const initialSeason = resolveScheduledSeason();
  const posthogConfig = getPostHogPublicConfig();

  return (
    <html
      lang="vi"
      className={beVietnamPro.variable}
      data-season={initialSeason}
      data-splash={initialSeason === "none" ? "done" : "show"}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-dvh antialiased">
        <PostHogProvider
          initialKey={posthogConfig?.key || ""}
          initialHost={posthogConfig?.host || ""}
        />
        <ThemeProvider initialSeason={initialSeason}>
          <SeasonalOverlay season={initialSeason} />
          <SeasonalSplash initialSeason={initialSeason} />
          <OfflineBanner />
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}

import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Đi Đâu Đây — Phòng chờ ăn uống & vui chơi 24h",
    short_name: "Đi Đâu Đây",
    description:
      "Mở phòng hẹn 24 giờ, chốt địa điểm, chia sẻ ảnh kèm định vị và trò chuyện cùng bạn bè.",
    start_url: "/",
    display: "standalone",
    background_color: "#FAF6EE",
    theme_color: "#C4492D",
    lang: "vi",
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
      },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}


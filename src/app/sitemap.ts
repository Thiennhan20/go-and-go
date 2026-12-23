import type { MetadataRoute } from "next";
import { getSiteUrl } from "@/lib/env";

export default function sitemap(): MetadataRoute.Sitemap {
  const siteUrl = getSiteUrl().replace(/\/+$/, "");

  return [
    {
      url: `${siteUrl}/`,
      changeFrequency: "hourly",
      priority: 1,
    },
    {
      url: `${siteUrl}/feed`,
      changeFrequency: "hourly",
      priority: 0.8,
    },
  ];
}


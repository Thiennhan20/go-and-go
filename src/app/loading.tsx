"use client";

import { LoaderCircle } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { SeasonalFullPageLoading } from "@/components/theme/SeasonalFullPageLoading";
import { useTheme } from "@/components/theme/ThemeProvider";

export default function Loading() {
  const pathname = usePathname();
  const { registerRouteLoading, splashActive } = useTheme();
  const isAdminRoute = Boolean(
    pathname && (pathname === "/admin" || pathname.startsWith("/admin/")),
  );

  useEffect(() => {
    if (isAdminRoute) return;
    return registerRouteLoading();
  }, [isAdminRoute, registerRouteLoading]);

  if (isAdminRoute) {
    return (
      <div
        role="status"
        aria-label="Đang tải"
        className="flex min-h-dvh items-center justify-center bg-[var(--bg-paper)] text-[var(--ink-secondary)]"
      >
        <LoaderCircle
          className="h-6 w-6 animate-spin text-[var(--accent-brick)]"
          aria-hidden="true"
        />
        <span className="sr-only">Đang tải…</span>
      </div>
    );
  }

  if (splashActive) {
    return <div aria-hidden="true" className="min-h-dvh bg-[var(--bg-paper)]" />;
  }

  return <SeasonalFullPageLoading />;
}

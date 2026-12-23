"use client";

import { LoaderCircle } from "lucide-react";
import { usePathname } from "next/navigation";
import { SeasonalFullPageLoading } from "@/components/theme/SeasonalFullPageLoading";

export default function Loading() {
  const pathname = usePathname();
  const isAdminRoute = Boolean(
    pathname && (pathname === "/admin" || pathname.startsWith("/admin/")),
  );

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

  return <SeasonalFullPageLoading variant="route" />;
}

"use client";

import { LoaderCircle, type LucideIcon } from "lucide-react";
import { useLinkStatus } from "next/link";

export function NavigationIcon({ icon: Icon, className }: { icon: LucideIcon; className: string }) {
  const { pending } = useLinkStatus();
  if (!pending) return <Icon className={className} aria-hidden="true" />;

  return (
    <>
      <LoaderCircle className={`${className} motion-safe:animate-spin`} aria-hidden="true" />
      <span role="status" className="sr-only">Đang tải trang…</span>
    </>
  );
}

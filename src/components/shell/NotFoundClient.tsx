"use client";

import { ArrowLeft, Camera, Compass, FolderHeart, LogIn } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

export function NotFoundClient() {
  const pathname = usePathname();
  const router = useRouter();
  const displayPath = pathname && pathname !== "/_not-found" ? pathname : null;

  return (
    <div className="space-y-5">
      {displayPath && (
        <div className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-[var(--border-paper)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs text-[var(--ink-secondary)]">
          <span className="shrink-0 font-semibold text-[var(--ink-muted)]">Đường dẫn:</span>
          <code className="truncate font-mono text-[var(--ink-primary)]">{displayPath}</code>
        </div>
      )}

      <div className="flex flex-col gap-2.5 sm:flex-row sm:justify-center">
        <Link
          href="/"
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[var(--accent-brick)] px-5 text-sm font-semibold text-white transition-colors hover:bg-[var(--accent-brick-hover)]"
        >
          <Compass className="h-4 w-4" aria-hidden="true" />
          <span>Về sảnh phòng chờ</span>
        </Link>
        <button
          type="button"
          onClick={() => router.back()}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-5 text-sm font-semibold text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-subtle)]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Quay lại trang trước</span>
        </button>
      </div>

      <div className="border-t border-[var(--border-paper)] pt-4">
        <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs font-semibold text-[var(--ink-secondary)]">
          <Link
            href="/feed"
            className="inline-flex items-center gap-1.5 hover:text-[var(--accent-brick)]"
          >
            <Camera className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Ảnh vui chơi</span>
          </Link>
          <Link
            href="/my-rooms"
            className="inline-flex items-center gap-1.5 hover:text-[var(--accent-brick)]"
          >
            <FolderHeart className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Phòng của tôi</span>
          </Link>
          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 hover:text-[var(--accent-brick)]"
          >
            <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Đăng nhập</span>
          </Link>
        </div>
      </div>
    </div>
  );
}


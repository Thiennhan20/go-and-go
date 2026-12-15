"use client";

import { AlertTriangle, Compass, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";

export default function AppErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[APP_ERROR_BOUNDARY]", error);
  }, [error]);

  return (
    <div className="flex min-h-dvh items-center justify-center bg-[var(--bg-paper)] px-4 py-12 text-[var(--ink-primary)]">
      <div className="w-full max-w-md rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-6 text-center shadow-sm space-y-5">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--status-danger-soft)] text-[var(--status-danger)]">
          <AlertTriangle className="h-6 w-6" aria-hidden="true" />
        </div>

        <div className="space-y-1.5">
          <h1 className="text-xl font-bold tracking-[-0.02em]">Đã có sự cố xảy ra</h1>
          <p className="text-sm leading-relaxed text-[var(--ink-secondary)]">
            Kết nối hoặc máy chủ đang gặp gián đoạn tạm thời. Bạn hãy thử tải lại trang hoặc quay về
            sảnh phòng chờ.
          </p>
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row sm:justify-center">
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[var(--accent-brick)] px-5 text-sm font-semibold text-white transition-colors hover:bg-[var(--accent-brick-hover)]"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span>Thử lại</span>
          </button>
          <Link
            href="/"
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-5 text-sm font-semibold text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-subtle)]"
          >
            <Compass className="h-4 w-4" aria-hidden="true" />
            <span>Về sảnh phòng chờ</span>
          </Link>
        </div>
      </div>
    </div>
  );
}


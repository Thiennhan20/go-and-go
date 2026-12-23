"use client";

import { RefreshCw, Wrench } from "lucide-react";
import { BrandMark } from "@/components/ui/BrandMark";

export function MaintenanceScreen({ message }: { message: string }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-[var(--bg-paper)] px-6 py-12 text-center text-[var(--ink-primary)]">
      <div className="w-full max-w-md space-y-5 rounded-3xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-7 shadow-sm">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-paper)]">
          <BrandMark className="h-10 w-10" />
        </div>

        <div className="space-y-2">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-[var(--status-warning-soft)] px-3 py-1 text-xs font-semibold text-[var(--status-warning)]">
            <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Đang bảo trì hệ thống</span>
          </div>
          <h1 className="text-xl font-bold tracking-[-0.02em]">Đi Đâu Đây tạm nghỉ một chút</h1>
          <p className="text-sm leading-relaxed text-[var(--ink-secondary)]">{message}</p>
        </div>

        <div className="pt-2">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-4 text-xs font-semibold text-[var(--ink-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Tải lại trang</span>
          </button>
        </div>
      </div>
    </div>
  );
}

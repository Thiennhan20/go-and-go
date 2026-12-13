import { BrandMark } from "@/components/ui/BrandMark";

export default function InviteLoading() {
  return (
    <div className="min-h-dvh bg-[var(--bg-paper)] px-4 py-10 text-[var(--ink-primary)]">
      <div className="mx-auto max-w-md space-y-6">
        <div className="flex items-center justify-center gap-2.5">
          <BrandMark />
          <span className="text-lg font-bold">Đi Đâu Đây</span>
        </div>

        <div
          role="status"
          aria-label="Đang kiểm tra lời mời"
          className="space-y-4 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-6 animate-pulse"
        >
          <span className="sr-only">Đang kiểm tra lời mời…</span>
          <div className="mx-auto h-12 w-12 rounded-full bg-[var(--bg-subtle)]" />
          <div className="mx-auto h-6 w-48 rounded-lg bg-[var(--bg-subtle)]" />
          <div className="mx-auto h-4 w-64 max-w-full rounded-lg bg-[var(--bg-subtle)]" />
          <div className="h-11 w-full rounded-xl bg-[var(--bg-subtle)]" />
        </div>
      </div>
    </div>
  );
}


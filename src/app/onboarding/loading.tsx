import { BrandMark } from "@/components/ui/BrandMark";

export default function OnboardingLoading() {
  return (
    <div className="min-h-dvh bg-[var(--bg-paper)] px-4 py-8 text-[var(--ink-primary)]">
      <div className="mx-auto max-w-xl space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <BrandMark />
            <span className="text-base font-bold">Đi Đâu Đây</span>
          </div>
          <div className="h-4 w-36 animate-pulse rounded-lg bg-[var(--bg-subtle)]" />
        </div>

        <div className="space-y-4 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
          <h1 className="text-xl font-bold">Chào mừng bạn tới Đi Đâu Đây</h1>
          <div className="flex flex-col gap-3 sm:flex-row animate-pulse">
            <div className="h-11 flex-1 rounded-xl bg-[var(--bg-subtle)]" />
            <div className="h-11 w-28 rounded-xl bg-[var(--bg-subtle)]" />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 animate-pulse">
          <div className="h-44 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)]" />
          <div className="h-44 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)]" />
        </div>
      </div>
    </div>
  );
}


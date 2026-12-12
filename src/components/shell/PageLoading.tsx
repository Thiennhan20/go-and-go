export function PageLoading() {
  return (
    <div role="status" aria-label="Đang tải trang" className="space-y-4 animate-pulse">
      <span className="sr-only">Đang tải trang…</span>
      <div className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5 space-y-3">
        <div className="h-6 w-48 rounded-lg bg-[var(--bg-subtle)]" />
        <div className="h-4 w-72 max-w-full rounded-lg bg-[var(--bg-subtle)]" />
        <div className="flex gap-2 pt-1">
          <div className="h-9 w-24 rounded-full bg-[var(--bg-subtle)]" />
          <div className="h-9 w-20 rounded-full bg-[var(--bg-subtle)]" />
          <div className="h-9 w-20 rounded-full bg-[var(--bg-subtle)]" />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {[0, 1].map((idx) => (
          <div
            key={idx}
            className="overflow-hidden rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)]"
          >
            <div className="h-40 w-full bg-[var(--bg-subtle)]" />
            <div className="p-4 space-y-2.5">
              <div className="h-5 w-2/3 rounded-lg bg-[var(--bg-subtle)]" />
              <div className="h-4 w-1/2 rounded-lg bg-[var(--bg-subtle)]" />
              <div className="h-10 w-full rounded-xl bg-[var(--bg-subtle)]" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function AdminLoading() {
  return (
    <div role="status" aria-label="Đang tải dữ liệu quản trị" className="space-y-6 animate-pulse">
      <span className="sr-only">Đang tải dữ liệu quản trị…</span>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
        <div className="space-y-2">
          <div className="h-7 w-48 rounded-lg bg-[var(--bg-subtle)]" />
          <div className="h-4 w-72 max-w-full rounded-lg bg-[var(--bg-subtle)]" />
        </div>
        <div className="flex gap-2">
          <div className="h-10 w-32 rounded-xl bg-[var(--bg-subtle)]" />
          <div className="h-10 w-36 rounded-xl bg-[var(--bg-subtle)]" />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((idx) => (
          <div
            key={idx}
            className="space-y-2 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-4"
          >
            <div className="h-4 w-28 rounded bg-[var(--bg-subtle)]" />
            <div className="h-8 w-16 rounded bg-[var(--bg-subtle)]" />
          </div>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        {[0, 1].map((idx) => (
          <div
            key={idx}
            className="space-y-3 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5"
          >
            <div className="h-5 w-44 rounded bg-[var(--bg-subtle)]" />
            <div className="space-y-2.5">
              <div className="h-11 rounded-xl bg-[var(--bg-subtle)]" />
              <div className="h-11 rounded-xl bg-[var(--bg-subtle)]" />
              <div className="h-11 rounded-xl bg-[var(--bg-subtle)]" />
            </div>
          </div>
        ))}
      </div>

      <div className="space-y-3 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
        <div className="h-5 w-44 rounded bg-[var(--bg-subtle)]" />
        <div className="h-12 rounded-xl bg-[var(--bg-subtle)]" />
        <div className="h-12 rounded-xl bg-[var(--bg-subtle)]" />
      </div>
    </div>
  );
}


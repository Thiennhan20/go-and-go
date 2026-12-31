import { LoaderCircle } from "lucide-react";

export function RouteLoadingIndicator({
  label = "Đang tải…",
  minHeightClass = "min-h-[40vh]",
}: {
  label?: string;
  minHeightClass?: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={label}
      className={`flex flex-col items-center justify-center gap-2.5 text-center text-[var(--ink-secondary)] ${minHeightClass}`}
    >
      <LoaderCircle
        className="h-6 w-6 animate-spin text-[var(--accent-brick)]"
        aria-hidden="true"
      />
      <span className="text-xs font-medium">{label}</span>
    </div>
  );
}

export function LobbyCardsSkeleton({ count = 2 }: { count?: number }) {
  return (
    <ul
      role="status"
      aria-label="Đang tải thêm phòng"
      className="grid gap-4 sm:grid-cols-2 animate-pulse"
    >
      <span className="sr-only">Đang tải thêm phòng…</span>
      {Array.from({ length: count }).map((_, idx) => (
        <li
          key={idx}
          className="flex flex-col overflow-hidden rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)]"
        >
          <div className="h-44 w-full bg-[var(--bg-subtle)]" />
          <div className="space-y-3 p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex gap-1.5">
                <div className="h-5 w-20 rounded-full bg-[var(--bg-subtle)]" />
                <div className="h-5 w-16 rounded-full bg-[var(--bg-subtle)]" />
              </div>
              <div className="h-4 w-14 rounded-lg bg-[var(--bg-subtle)]" />
            </div>
            <div className="h-6 w-3/4 rounded-lg bg-[var(--bg-subtle)]" />
            <div className="h-4 w-full rounded-lg bg-[var(--bg-subtle)]" />
            <div className="flex gap-3 pt-1">
              <div className="h-4 w-24 rounded-lg bg-[var(--bg-subtle)]" />
              <div className="h-4 w-16 rounded-lg bg-[var(--bg-subtle)]" />
              <div className="h-4 w-14 rounded-lg bg-[var(--bg-subtle)]" />
            </div>
            <div className="flex gap-2 border-t border-[var(--border-paper)] pt-3">
              <div className="h-10 flex-1 rounded-xl bg-[var(--bg-subtle)]" />
              <div className="h-10 flex-1 rounded-xl bg-[var(--bg-subtle)]" />
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function FeedGridSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div
      role="status"
      aria-label="Đang tải thêm khoảnh khắc"
      className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 animate-pulse"
    >
      <span className="sr-only">Đang tải thêm khoảnh khắc…</span>
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="overflow-hidden rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)]"
        >
          <div className="h-52 w-full bg-[var(--bg-subtle)]" />
          <div className="space-y-3 p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="h-6 w-6 rounded-full bg-[var(--bg-subtle)]" />
                <div className="h-4 w-24 rounded-lg bg-[var(--bg-subtle)]" />
              </div>
              <div className="h-3.5 w-20 rounded-lg bg-[var(--bg-subtle)]" />
            </div>
            <div className="h-4 w-5/6 rounded-lg bg-[var(--bg-subtle)]" />
            <div className="flex items-center justify-between border-t border-[var(--border-paper)] pt-2.5">
              <div className="h-5 w-20 rounded-full bg-[var(--bg-subtle)]" />
              <div className="h-4 w-24 rounded-lg bg-[var(--bg-subtle)]" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function MyRoomsCardsSkeleton({ count = 2 }: { count?: number }) {
  return (
    <ul
      role="status"
      aria-label="Đang tải thêm phòng"
      className="grid gap-3 sm:grid-cols-2 animate-pulse"
    >
      <span className="sr-only">Đang tải thêm phòng…</span>
      {Array.from({ length: count }).map((_, idx) => (
        <li
          key={idx}
          className="space-y-3 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex gap-1.5">
              <div className="h-5 w-20 rounded-full bg-[var(--bg-subtle)]" />
              <div className="h-5 w-16 rounded-full bg-[var(--bg-subtle)]" />
            </div>
            <div className="h-4 w-16 rounded-lg bg-[var(--bg-subtle)]" />
          </div>
          <div className="h-5 w-2/3 rounded-lg bg-[var(--bg-subtle)]" />
          <div className="flex items-center justify-between border-t border-[var(--border-paper)] pt-2.5">
            <div className="h-4 w-32 rounded-lg bg-[var(--bg-subtle)]" />
            <div className="h-4 w-20 rounded-lg bg-[var(--bg-subtle)]" />
          </div>
        </li>
      ))}
    </ul>
  );
}

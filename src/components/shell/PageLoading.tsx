import { LoaderCircle } from "lucide-react";

export function PageLoading() {
  return (
    <div
      role="status"
      className="flex min-h-20 items-center justify-center gap-2 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] px-4 text-sm text-[var(--ink-secondary)]"
    >
      <LoaderCircle className="h-4 w-4 text-[var(--accent-brick)] motion-safe:animate-spin" aria-hidden="true" />
      <span>Đang tải trang…</span>
    </div>
  );
}

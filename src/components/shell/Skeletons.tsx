import { Plus, Search } from "lucide-react";
import { ALL_SESSION_TYPES } from "@/lib/domain/session-types";

export function LobbyCardsSkeleton({ count = 4 }: { count?: number }) {
  return (
    <ul
      role="status"
      aria-label="Đang tải danh sách phòng"
      className="grid gap-4 sm:grid-cols-2 animate-pulse"
    >
      <span className="sr-only">Đang tải danh sách phòng…</span>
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

export function LobbyPageFallback() {
  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <h1 className="text-2xl font-bold tracking-[-0.02em] text-[var(--ink-primary)] sm:text-3xl">
              Phòng chờ ăn uống &amp; vui chơi
            </h1>
            <p className="max-w-2xl text-sm text-[var(--ink-secondary)]">
              Xem tự do mọi phòng đang mở trong 24 giờ không cần đăng nhập. Muốn tham gia, tạo phòng
              hoặc đăng ảnh check-in kèm định vị thì xác minh nhanh qua email.
            </p>
          </div>
          <span className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-[var(--accent-brick)] px-5 text-sm font-semibold text-white">
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Tạo phòng 24h</span>
          </span>
        </div>

        <div className="mt-4 space-y-3 border-t border-[var(--border-paper)] pt-4" aria-hidden="true">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="relative flex flex-1 items-center rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] min-h-11 pl-10 pr-3.5 text-sm text-[var(--ink-muted)]">
              <Search
                className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-[var(--ink-muted)]"
                aria-hidden="true"
              />
              <span className="truncate">Tìm phòng theo tên, khu vực, món ăn hoặc hoạt động...</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex min-h-10 items-center rounded-xl border border-[var(--ink-primary)] bg-[var(--ink-primary)] px-3 text-xs font-semibold text-[var(--bg-paper)]">
                Tất cả phòng
              </span>
              <span className="inline-flex min-h-10 items-center rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] px-3 text-xs font-semibold text-[var(--ink-secondary)]">
                Công khai
              </span>
              <span className="inline-flex min-h-10 items-center rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] px-3 text-xs font-semibold text-[var(--ink-secondary)]">
                Riêng tư
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex min-h-9 items-center rounded-full border border-[var(--accent-brick)] bg-[var(--accent-brick-soft)] px-3 text-xs font-semibold text-[var(--accent-brick)]">
                Mọi buổi
              </span>
              {ALL_SESSION_TYPES.map((s) => (
                <span
                  key={s.id}
                  className="inline-flex min-h-9 items-center rounded-full border border-[var(--border-paper)] bg-[var(--bg-paper)] px-3 text-xs font-semibold text-[var(--ink-secondary)]"
                >
                  {s.shortLabel}
                </span>
              ))}
            </div>
            <span className="inline-flex items-center gap-2 text-xs font-medium text-[var(--ink-secondary)]">
              <span className="h-4 w-4 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)]" />
              <span>Hiện cả phòng đã hết 24h</span>
            </span>
          </div>
        </div>
      </section>

      <LobbyCardsSkeleton count={4} />
    </div>
  );
}

export function FeedGridSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div
      role="status"
      aria-label="Đang tải ảnh vui chơi"
      className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 animate-pulse"
    >
      <span className="sr-only">Đang tải ảnh vui chơi…</span>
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

export function FeedPageFallback() {
  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
        <h1 className="text-2xl font-bold tracking-[-0.02em]">Ảnh vui chơi &amp; định vị</h1>
        <p className="mt-1 text-sm text-[var(--ink-secondary)]">
          Khoảnh khắc ăn uống, cà phê và tụ tập kèm địa điểm được chia sẻ từ các phòng công khai.
        </p>
      </section>
      <FeedGridSkeleton count={6} />
    </div>
  );
}

export function MyRoomsCardsSkeleton({ count = 4 }: { count?: number }) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2 animate-pulse">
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

export function MyRoomsContentSkeleton() {
  return (
    <div role="status" aria-label="Đang tải hồ sơ và phòng của tôi" className="space-y-5">
      <span className="sr-only">Đang tải hồ sơ và phòng của tôi…</span>
      <div className="space-y-4 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5 animate-pulse">
        <div className="flex items-center gap-3">
          <div className="h-14 w-14 rounded-full bg-[var(--bg-subtle)]" />
          <div className="space-y-2">
            <div className="h-4 w-36 rounded-lg bg-[var(--bg-subtle)]" />
            <div className="h-3.5 w-48 rounded-lg bg-[var(--bg-subtle)]" />
          </div>
        </div>
        <div className="flex gap-2">
          <div className="h-11 flex-1 rounded-xl bg-[var(--bg-subtle)]" />
          <div className="h-11 w-24 rounded-xl bg-[var(--bg-subtle)]" />
        </div>
      </div>
      <MyRoomsCardsSkeleton count={4} />
    </div>
  );
}

export function MyRoomsPageFallback() {
  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-[-0.02em]">Hồ sơ &amp; Phòng của tôi</h1>
            <p className="mt-1 text-sm text-[var(--ink-secondary)]">
              Quản lý ảnh đại diện (R2), tên hiển thị và các phòng 24h bạn đã tạo hoặc tham gia.
            </p>
          </div>
          <span className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[var(--accent-brick)] px-4 text-sm font-semibold text-white">
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Tạo phòng 24h</span>
          </span>
        </div>
      </section>
      <MyRoomsContentSkeleton />
    </div>
  );
}

export function RoomHubSkeleton() {
  return (
    <div role="status" aria-label="Đang tải phòng" className="space-y-5 animate-pulse">
      <span className="sr-only">Đang tải thông tin phòng…</span>
      <div className="overflow-hidden rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)]">
        <div className="h-48 w-full bg-[var(--bg-subtle)] sm:h-56" />
        <div className="space-y-3 p-5">
          <div className="flex gap-2">
            <div className="h-6 w-24 rounded-full bg-[var(--bg-subtle)]" />
            <div className="h-6 w-20 rounded-full bg-[var(--bg-subtle)]" />
          </div>
          <div className="h-7 w-2/3 rounded-lg bg-[var(--bg-subtle)]" />
          <div className="h-4 w-1/2 rounded-lg bg-[var(--bg-subtle)]" />
        </div>
      </div>
      <div className="space-y-4 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
        <div className="h-6 w-48 rounded-lg bg-[var(--bg-subtle)]" />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className="overflow-hidden rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)]"
            >
              <div className="h-48 w-full bg-[var(--bg-subtle)]" />
              <div className="space-y-2 p-3">
                <div className="h-4 w-28 rounded-lg bg-[var(--bg-subtle)]" />
                <div className="h-3.5 w-3/4 rounded-lg bg-[var(--bg-subtle)]" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function VoteTabSkeleton() {
  return (
    <div role="status" aria-label="Đang tải phiên bình chọn" className="space-y-5 animate-pulse">
      <span className="sr-only">Đang tải phiên bình chọn…</span>
      <div className="space-y-3 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="h-6 w-32 rounded-full bg-[var(--bg-subtle)]" />
          <div className="h-4 w-24 rounded-lg bg-[var(--bg-subtle)]" />
        </div>
        <div className="h-7 w-64 max-w-full rounded-lg bg-[var(--bg-subtle)]" />
        <div className="flex flex-wrap gap-2 pt-1">
          <div className="h-10 w-32 rounded-xl bg-[var(--bg-subtle)]" />
          <div className="h-10 w-36 rounded-xl bg-[var(--bg-subtle)]" />
        </div>
      </div>

      <div className="space-y-3 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
        <div className="h-6 w-48 rounded-lg bg-[var(--bg-subtle)]" />
        {[0, 1, 2].map((idx) => (
          <div
            key={idx}
            className="flex flex-col justify-between gap-3 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] p-4 sm:flex-row sm:items-center"
          >
            <div className="space-y-2 flex-1">
              <div className="h-5 w-48 rounded-lg bg-[var(--bg-subtle)]" />
              <div className="h-3.5 w-64 max-w-full rounded-lg bg-[var(--bg-subtle)]" />
              <div className="h-2 w-full max-w-xs rounded-full bg-[var(--bg-subtle)]" />
            </div>
            <div className="h-10 w-28 shrink-0 rounded-xl bg-[var(--bg-subtle)]" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function ExploreTabSkeleton() {
  return (
    <div role="status" aria-label="Đang tải tìm quán" className="space-y-5 animate-pulse">
      <span className="sr-only">Đang tải tìm quán…</span>
      <div className="space-y-3 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
        <div className="h-6 w-52 rounded-lg bg-[var(--bg-subtle)]" />
        <div className="flex gap-2">
          <div className="h-11 flex-1 rounded-xl bg-[var(--bg-subtle)]" />
          <div className="h-11 w-24 rounded-xl bg-[var(--bg-subtle)]" />
        </div>
        <div className="flex flex-wrap gap-2">
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="h-9 w-24 rounded-full bg-[var(--bg-subtle)]" />
          ))}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="h-80 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-subtle)]" />
        <div className="space-y-3">
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className="space-y-2 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-4"
            >
              <div className="h-5 w-48 rounded-lg bg-[var(--bg-subtle)]" />
              <div className="h-3.5 w-64 max-w-full rounded-lg bg-[var(--bg-subtle)]" />
              <div className="flex gap-2 pt-1">
                <div className="h-9 w-28 rounded-xl bg-[var(--bg-subtle)]" />
                <div className="h-9 w-24 rounded-xl bg-[var(--bg-subtle)]" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function GroupOverviewTabSkeleton() {
  return (
    <div role="status" aria-label="Đang tải thành viên và cài đặt phòng" className="space-y-5 animate-pulse">
      <span className="sr-only">Đang tải thông tin thành viên…</span>
      <div className="space-y-3 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
        <div className="flex gap-2">
          <div className="h-6 w-24 rounded-full bg-[var(--bg-subtle)]" />
          <div className="h-6 w-20 rounded-full bg-[var(--bg-subtle)]" />
        </div>
        <div className="h-7 w-56 rounded-lg bg-[var(--bg-subtle)]" />
        <div className="h-11 w-full rounded-xl bg-[var(--bg-subtle)]" />
      </div>

      <div className="space-y-3 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
        <div className="h-6 w-40 rounded-lg bg-[var(--bg-subtle)]" />
        {[0, 1, 2].map((idx) => (
          <div
            key={idx}
            className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] px-3.5 py-2.5"
          >
            <div className="flex items-center gap-2.5">
              <div className="h-9 w-9 rounded-full bg-[var(--bg-subtle)]" />
              <div className="space-y-1.5">
                <div className="h-4 w-32 rounded-lg bg-[var(--bg-subtle)]" />
                <div className="h-3 w-20 rounded-lg bg-[var(--bg-subtle)]" />
              </div>
            </div>
            <div className="h-6 w-16 rounded-full bg-[var(--bg-subtle)]" />
          </div>
        ))}
      </div>
    </div>
  );
}

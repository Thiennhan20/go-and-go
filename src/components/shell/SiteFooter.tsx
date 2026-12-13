import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="border-t border-[var(--border-paper)] bg-[var(--bg-surface)]/70">
      <div className="mx-auto flex max-w-5xl flex-col gap-2 px-4 py-4 text-xs text-[var(--ink-muted)] sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-[var(--ink-secondary)]">Đi Đâu Đây</span>
          <span>·</span>
          <span>Lên kèo ăn uống, cà phê &amp; lưu khoảnh khắc 24h</span>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <Link href="/" className="hover:text-[var(--ink-primary)]">
            Phòng chờ
          </Link>
          <Link href="/feed" className="hover:text-[var(--ink-primary)]">
            Ảnh vui chơi
          </Link>
          <Link href="/my-rooms" className="hover:text-[var(--ink-primary)]">
            Phòng của tôi
          </Link>
          <span className="font-medium text-[var(--ink-secondary)]">thiennhan.cv</span>
        </div>
      </div>
    </footer>
  );
}


import { Camera, Compass, FolderHeart } from "lucide-react";
import Link from "next/link";
import { PageLoading } from "@/components/shell/PageLoading";
import { SiteFooter } from "@/components/shell/SiteFooter";
import { BrandMark } from "@/components/ui/BrandMark";

const NAV_ITEMS = [
  { href: "/", label: "Phòng chờ", icon: Compass },
  { href: "/feed", label: "Ảnh vui chơi", icon: Camera },
  { href: "/my-rooms", label: "Phòng của tôi", icon: FolderHeart },
] as const;

export default function Loading() {
  return (
    <div className="flex min-h-dvh flex-col bg-[var(--bg-paper)] text-[var(--ink-primary)] pb-safe-nav md:pb-0">
      <header className="sticky top-0 z-30 border-b border-[var(--border-paper)] bg-[var(--bg-paper)]/[0.98] md:bg-[var(--bg-paper)]/95">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-3 py-2.5 sm:px-4 sm:py-3">
          <Link
            href="/"
            className="flex min-h-10 shrink-0 items-center gap-2 rounded-xl px-1 text-[var(--ink-primary)] sm:min-h-11 sm:gap-2.5"
          >
            <BrandMark />
            <span className="whitespace-nowrap text-sm font-bold tracking-[-0.02em] sm:text-base">
              Đi Đâu Đây
            </span>
          </Link>

          <nav aria-label="Điều hướng sảnh chính" className="hidden items-center gap-1 md:flex">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl px-4 text-sm font-semibold text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <span className="inline-flex h-9 w-9 shrink-0 rounded-full border border-[var(--border-paper)] bg-[var(--bg-surface)] sm:h-10 sm:w-10" />
            <span className="mx-0.5 h-5 w-px bg-[var(--border-paper)]" aria-hidden="true" />
            <span className="inline-flex h-9 w-9 shrink-0 animate-pulse rounded-full border border-[var(--border-paper)] bg-[var(--bg-subtle)] sm:h-10 sm:w-10" />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 pt-5 pb-6">
        <PageLoading />
      </main>

      <SiteFooter />

      <nav
        aria-label="Điều hướng điện thoại"
        className="fixed bottom-0 left-0 right-0 z-30 border-t border-[var(--border-paper)] bg-[var(--bg-surface)]/[0.98] md:hidden bottom-nav-safe"
      >
        <div className="mx-auto grid max-w-md grid-cols-3 gap-1 px-2 py-1.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className="flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-xs font-semibold text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

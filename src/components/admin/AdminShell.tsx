"use client";

import {
  ArrowLeft,
  ClipboardList,
  FolderKanban,
  LayoutDashboard,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ThemeControls } from "@/components/theme/ThemeControls";
import type { AdminRole } from "@/lib/security/admin-auth";

interface AdminShellProps {
  admin: {
    userId: string;
    email: string;
    displayName: string;
    role: AdminRole;
  };
  children: React.ReactNode;
}

const NAV_ITEMS = [
  { href: "/admin", label: "Tổng quan", icon: LayoutDashboard, exact: true },
  { href: "/admin/rooms", label: "Quản lý phòng", icon: FolderKanban, exact: false },
  { href: "/admin/audit", label: "Nhật ký", icon: ClipboardList, exact: false },
  { href: "/admin/seasonal", label: "Hiệu ứng lễ", icon: Sparkles, exact: false },
];

export function AdminShell({ admin, children }: AdminShellProps) {
  const pathname = usePathname();

  return (
    <div className="min-h-dvh bg-[var(--bg-paper)] text-[var(--ink-primary)] pb-safe-nav md:pb-12">
      <header className="sticky top-0 z-30 border-b border-[var(--border-paper)] bg-[var(--bg-paper)]/[0.98] md:bg-[var(--bg-paper)]/95 md:backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3 py-2.5 sm:px-4 sm:py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <Link
              href="/"
              title="Về trang chính"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-surface)] px-2.5 text-xs font-semibold text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
            >
              <ArrowLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Về app</span>
            </Link>

            <div className="flex min-w-0 items-center gap-2">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-brick)] text-white">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0 leading-tight">
                <p className="truncate text-sm font-bold tracking-[-0.01em] sm:text-base">
                  Quản trị hệ thống
                </p>
                <p className="hidden truncate text-[11px] text-[var(--ink-muted)] sm:block">
                  {admin.displayName} ·{" "}
                  {admin.role === "super_admin" ? "Super Admin" : "Admin"}
                </p>
              </div>
            </div>
          </div>

          <nav aria-label="Điều hướng quản trị" className="hidden md:flex items-center gap-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = item.exact
                ? pathname === item.href
                : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold transition-colors ${
                    active
                      ? "bg-[var(--ink-primary)] text-[var(--bg-paper)]"
                      : "text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--status-finalized-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--status-finalized)]">
              <ShieldCheck className="h-3 w-3" aria-hidden="true" />
              <span className="hidden sm:inline">Dual-Key</span>
            </span>
            <ThemeControls />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-3 py-5 sm:px-4 sm:py-6">{children}</main>

      <nav
        aria-label="Điều hướng quản trị di động"
        className="bottom-nav-safe fixed inset-x-0 bottom-0 z-30 border-t border-[var(--border-paper)] bg-[var(--bg-surface)] md:hidden"
      >
        <div className="grid grid-cols-4 gap-1 px-1.5 py-1.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = item.exact
              ? pathname === item.href
              : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[11px] font-semibold ${
                  active
                    ? "bg-[var(--accent-brick-soft)] text-[var(--accent-brick)]"
                    : "text-[var(--ink-secondary)]"
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}


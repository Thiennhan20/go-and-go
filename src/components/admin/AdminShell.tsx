"use client";

import {
  ArrowLeft,
  ClipboardList,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserRound,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { ProfileModal } from "@/components/profile/ProfileModal";
import { ThemeControls } from "@/components/theme/ThemeControls";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { resetAnalyticsUser } from "@/lib/analytics/client";
import { useBodyScrollLock } from "@/lib/client/use-body-scroll-lock";
import type { AuthProvider, Profile } from "@/lib/domain/types";
import type { AdminRole } from "@/lib/security/admin-auth";

interface AdminShellProps {
  admin: {
    userId: string;
    email: string;
    displayName: string;
    avatarUrl?: string | null;
    hasCustomAvatar?: boolean;
    hasDefaultAvatar?: boolean;
    authProvider?: AuthProvider;
    createdAt?: string;
    role: AdminRole;
  };
  children: React.ReactNode;
}

const NAV_GROUPS = [
  {
    label: "Điều hành",
    items: [
      { href: "/admin", label: "Tổng quan", icon: LayoutDashboard, exact: true },
      { href: "/admin/rooms", label: "Quản lý phòng", icon: FolderKanban, exact: false },
      { href: "/admin/users", label: "Người dùng", icon: Users, exact: false },
      { href: "/admin/moderation", label: "Kiểm duyệt", icon: ShieldAlert, exact: false },
    ],
  },
  {
    label: "Giao diện & Hệ thống",
    items: [
      { href: "/admin/seasonal", label: "Hiệu ứng lễ", icon: Sparkles, exact: false },
      { href: "/admin/system", label: "Hệ thống", icon: Settings2, exact: false },
      { href: "/admin/audit", label: "Nhật ký", icon: ClipboardList, exact: false },
    ],
  },
];

const MOBILE_PRIMARY_ITEMS = [
  { href: "/admin", label: "Tổng quan", icon: LayoutDashboard, exact: true },
  { href: "/admin/rooms", label: "Phòng", icon: FolderKanban, exact: false },
  { href: "/admin/users", label: "User", icon: Users, exact: false },
  { href: "/admin/moderation", label: "Duyệt", icon: ShieldAlert, exact: false },
];

const SIDEBAR_COLLAPSE_KEY = "go-and-go-admin-sidebar-collapsed";

function isActivePath(pathname: string, href: string, exact: boolean): boolean {
  return exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
}

function getPageTitle(pathname: string): string {
  if (pathname === "/admin") return "Tổng quan hệ thống";
  if (pathname.startsWith("/admin/rooms/")) return "Chi tiết phòng";
  if (pathname.startsWith("/admin/rooms")) return "Quản lý phòng";
  if (pathname.startsWith("/admin/users")) return "Quản lý người dùng";
  if (pathname.startsWith("/admin/moderation")) return "Kiểm duyệt nội dung";
  if (pathname.startsWith("/admin/seasonal")) return "Hiệu ứng mùa lễ";
  if (pathname.startsWith("/admin/system")) return "Cấu hình hệ thống";
  if (pathname.startsWith("/admin/audit")) return "Nhật ký quản trị";
  return "Quản trị hệ thống";
}

export function AdminShell({ admin, children }: AdminShellProps) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  useBodyScrollLock(drawerOpen);

  useEffect(() => {
    try {
      if (localStorage.getItem(SIDEBAR_COLLAPSE_KEY) === "1") {
        setCollapsed(true);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  function toggleCollapsed() {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSE_KEY, next ? "1" : "0");
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }

  return (
    <div className="flex min-h-dvh bg-[var(--bg-paper)] text-[var(--ink-primary)]">
      {/* Desktop Sidebar */}
      <aside
        aria-label="Thanh bên quản trị"
        className={`sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-[var(--border-paper)] bg-[var(--bg-surface)] transition-[width] duration-200 md:flex ${
          collapsed ? "w-[72px]" : "w-60"
        }`}
      >
        <div
          className={`flex h-16 shrink-0 items-center border-b border-[var(--border-paper)] px-3 ${
            collapsed ? "justify-center" : "justify-between gap-2"
          }`}
        >
          <Link
            href="/admin"
            title="Quản trị Đi Đâu Đây"
            className="inline-flex min-h-10 min-w-0 items-center gap-2.5 rounded-xl px-1 text-[var(--ink-primary)]"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-brick-solid)] text-white">
              <ShieldCheck className="h-[18px] w-[18px]" aria-hidden="true" />
            </span>
            {!collapsed && (
              <span className="min-w-0">
                <span className="block truncate text-sm font-bold tracking-[-0.02em]">
                  Quản trị
                </span>
                <span className="block truncate text-[11px] font-medium text-[var(--ink-muted)]">
                  Đi Đâu Đây
                </span>
              </span>
            )}
          </Link>

          {!collapsed && (
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label="Thu gọn thanh bên"
              title="Thu gọn thanh bên"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
            >
              <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        <nav className="min-h-0 flex-1 space-y-5 overflow-y-auto px-2.5 py-4">
          {NAV_GROUPS.map((group) => (
            <div key={group.label} className="space-y-1">
              {!collapsed && (
                <p className="px-2.5 pb-1 text-[11px] font-semibold text-[var(--ink-muted)]">
                  {group.label}
                </p>
              )}
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = isActivePath(pathname, item.href, item.exact);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    title={collapsed ? item.label : undefined}
                    aria-current={active ? "page" : undefined}
                    className={`flex min-h-10 items-center rounded-xl text-sm font-semibold transition-colors ${
                      collapsed ? "justify-center px-2" : "gap-2.5 px-3"
                    } ${
                      active
                        ? "bg-[var(--ink-primary)] text-[var(--bg-paper)]"
                        : "text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="shrink-0 space-y-2 border-t border-[var(--border-paper)] p-2.5">
          {collapsed && (
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label="Mở rộng thanh bên"
              title="Mở rộng thanh bên"
              className="flex min-h-10 w-full items-center justify-center rounded-xl text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
            >
              <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
          <Link
            href="/"
            title="Về trang chính"
            className={`flex min-h-10 items-center rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] text-xs font-semibold text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] ${
              collapsed ? "justify-center px-2" : "gap-2 px-3"
            }`}
          >
            <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
            {!collapsed && <span className="truncate">Về trang chính</span>}
          </Link>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col pb-safe-nav md:pb-10">
        <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-2 border-b border-[var(--border-paper)] bg-[var(--bg-paper)]/[0.98] px-3 sm:px-5 md:bg-[var(--bg-paper)]/95 md:backdrop-blur-sm">
          <div className="flex min-w-0 items-center gap-2.5">
            <Link
              href="/admin"
              aria-label="Về tổng quan quản trị"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-brick-solid)] text-white md:hidden"
            >
              <ShieldCheck className="h-[18px] w-[18px]" aria-hidden="true" />
            </Link>
            <p className="truncate text-sm font-bold tracking-[-0.02em] text-[var(--ink-primary)] sm:text-base">
              {getPageTitle(pathname)}
            </p>
            <span className="hidden items-center gap-1 rounded-full bg-[var(--status-finalized-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--status-finalized)] sm:inline-flex">
              <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>{admin.role === "super_admin" ? "Super Admin" : "Admin"}</span>
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <ThemeControls />
            <span className="mx-0.5 h-5 w-px bg-[var(--border-paper)]" aria-hidden="true" />
            <AdminAccountMenu admin={admin} />
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-3 py-5 sm:px-5 sm:py-6">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Nav */}
      <nav
        aria-label="Điều hướng quản trị di động"
        className="bottom-nav-safe fixed inset-x-0 bottom-0 z-30 border-t border-[var(--border-paper)] bg-[var(--bg-surface)] md:hidden"
      >
        <div className="grid grid-cols-5 gap-0.5 px-1.5 py-1.5">
          {MOBILE_PRIMARY_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = isActivePath(pathname, item.href, item.exact);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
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
          <button
            type="button"
            aria-label="Mở tất cả mục quản trị"
            aria-expanded={drawerOpen}
            onClick={() => setDrawerOpen(true)}
            className={`flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[11px] font-semibold ${
              drawerOpen ||
              pathname.startsWith("/admin/seasonal") ||
              pathname.startsWith("/admin/system") ||
              pathname.startsWith("/admin/audit")
                ? "bg-[var(--accent-brick-soft)] text-[var(--accent-brick)]"
                : "text-[var(--ink-secondary)]"
            }`}
          >
            <Menu className="h-4 w-4" aria-hidden="true" />
            <span>Thêm</span>
          </button>
        </div>
      </nav>

      {/* Mobile Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div
            aria-hidden="true"
            onClick={() => setDrawerOpen(false)}
            className="absolute inset-0 bg-black/50"
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Danh mục quản trị"
            className="absolute inset-y-0 right-0 flex w-72 max-w-[85vw] flex-col border-l border-[var(--border-paper)] bg-[var(--bg-surface)] shadow-xl"
          >
            <div className="flex h-16 shrink-0 items-center justify-between border-b border-[var(--border-paper)] px-4">
              <div className="flex items-center gap-2 font-bold">
                <ShieldCheck className="h-5 w-5 text-[var(--accent-brick)]" aria-hidden="true" />
                <span>Danh mục quản trị</span>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Đóng danh mục"
                className="flex h-10 w-10 items-center justify-center rounded-xl text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
              {NAV_GROUPS.map((group) => (
                <div key={group.label} className="space-y-1">
                  <p className="px-2.5 pb-1 text-[11px] font-semibold text-[var(--ink-muted)]">
                    {group.label}
                  </p>
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const active = isActivePath(pathname, item.href, item.exact);
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={() => setDrawerOpen(false)}
                        aria-current={active ? "page" : undefined}
                        className={`flex min-h-11 items-center gap-2.5 rounded-xl px-3 text-sm font-semibold ${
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
                </div>
              ))}
            </div>
            <div className="shrink-0 border-t border-[var(--border-paper)] p-4">
              <Link
                href="/"
                onClick={() => setDrawerOpen(false)}
                className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] text-sm font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>Về trang chính</span>
              </Link>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}

function AdminAccountMenu({ admin }: { admin: AdminShellProps["admin"] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState(false);
  const [localProfile, setLocalProfile] = useState<Profile>({
    id: admin.userId,
    email: admin.email,
    displayName: admin.displayName,
    avatarUrl: admin.avatarUrl ?? null,
    hasCustomAvatar: admin.hasCustomAvatar ?? false,
    hasDefaultAvatar: admin.hasDefaultAvatar ?? false,
    authProvider: admin.authProvider ?? "email",
    isAdmin: true,
    createdAt: admin.createdAt ?? new Date().toISOString(),
  });

  useEffect(() => {
    setLocalProfile((prev) => ({
      ...prev,
      id: admin.userId,
      email: admin.email,
      displayName: admin.displayName,
      avatarUrl: admin.avatarUrl ?? null,
      hasCustomAvatar: admin.hasCustomAvatar ?? prev.hasCustomAvatar,
      hasDefaultAvatar: admin.hasDefaultAvatar ?? prev.hasDefaultAvatar,
      authProvider: admin.authProvider ?? prev.authProvider,
    }));
  }, [admin]);

  const menuId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const accountName = localProfile.displayName.trim() || localProfile.email || "Quản trị viên";

  useEffect(() => {
    if (!open) return;

    function handleOutsidePointerDown(event: PointerEvent) {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) {
        setOpen(false);
      }
    }

    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }

    document.addEventListener("pointerdown", handleOutsidePointerDown);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("pointerdown", handleOutsidePointerDown);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [open]);

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    setLogoutError(false);
    try {
      const res = await fetch("/api/auth/logout", { method: "POST" });
      if (!res.ok) {
        setLogoutError(true);
        return;
      }
      resetAnalyticsUser();
      setOpen(false);
      router.push("/");
      router.refresh();
    } catch {
      setLogoutError(true);
    } finally {
      setLoggingOut(false);
    }
  }

  return (
    <>
      <div
        ref={rootRef}
        className="relative shrink-0"
        onBlur={(event) => {
          if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
            setOpen(false);
          }
        }}
      >
        <button
          ref={triggerRef}
          type="button"
          aria-label="Menu tài khoản quản trị"
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          title={accountName}
          onClick={() => setOpen((previous) => !previous)}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border-paper)] bg-[var(--bg-surface)] text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-subtle)] sm:h-10 sm:w-10"
        >
          <UserAvatar
            name={accountName}
            avatarUrl={localProfile.avatarUrl}
            size="sm"
            className="sm:h-8 sm:w-8"
          />
        </button>

        {open && (
          <div
            id={menuId}
            className="absolute right-0 top-full z-40 mt-2 w-64 max-w-[calc(100dvw-2rem)] rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-2 shadow-lg"
          >
            <div className="mb-1 border-b border-[var(--border-paper)] px-2.5 pt-1.5 pb-2.5">
              <p className="truncate text-sm font-semibold text-[var(--ink-primary)]">
                {accountName}
              </p>
              {localProfile.email && localProfile.email !== accountName && (
                <p className="truncate text-xs text-[var(--ink-secondary)]">{localProfile.email}</p>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center rounded-full border border-[var(--border-paper)] bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-semibold text-[var(--ink-secondary)]">
                  {admin.role === "super_admin" ? "Super Admin" : "Admin"}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--status-finalized-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--status-finalized)]">
                  <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>Dual-Key</span>
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setProfileOpen(true);
              }}
              className="flex min-h-10 w-full items-center gap-2 rounded-xl px-2.5 text-left text-sm font-medium hover:bg-[var(--bg-subtle)]"
            >
              <UserRound className="h-4 w-4 shrink-0 text-[var(--ink-secondary)]" aria-hidden="true" />
              <span>Hồ sơ cá nhân</span>
            </button>

            <Link
              href="/"
              onClick={() => setOpen(false)}
              className="flex min-h-10 w-full items-center gap-2 rounded-xl px-2.5 text-left text-sm font-medium hover:bg-[var(--bg-subtle)]"
            >
              <ArrowLeft className="h-4 w-4 shrink-0 text-[var(--ink-secondary)]" aria-hidden="true" />
              <span>Về trang chính</span>
            </Link>

            <button
              type="button"
              onClick={() => void handleLogout()}
              disabled={loggingOut}
              className="flex min-h-10 w-full items-center gap-2 rounded-xl px-2.5 text-left text-sm font-medium text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)] disabled:opacity-60"
            >
              <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{loggingOut ? "Đang đăng xuất…" : "Đăng xuất"}</span>
            </button>

            {logoutError && (
              <p role="alert" className="px-2.5 pb-1.5 text-xs text-[var(--status-danger)]">
                Chưa thể đăng xuất. Vui lòng thử lại.
              </p>
            )}
          </div>
        )}
      </div>

      <ProfileModal
        open={profileOpen}
        profile={localProfile}
        onClose={() => setProfileOpen(false)}
        onUpdated={(updated) => {
          setLocalProfile(updated);
          router.refresh();
        }}
      />
    </>
  );
}

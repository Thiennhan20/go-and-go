"use client";

import { Camera, Compass, FolderHeart } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { AuthProfileContext } from "@/components/auth/AuthProfileContext";
import { ThemeControls } from "@/components/theme/ThemeControls";

const AuthModal = dynamic(
  () => import("@/components/auth/AuthModal").then((m) => m.AuthModal),
  { ssr: false },
);
import { BrandMark } from "@/components/ui/BrandMark";
import type { Profile } from "@/lib/domain/types";
import { AccountMenu } from "./AccountMenu";
import { MainProfileContext } from "./MainProfileContext";
import { NavigationIcon } from "./NavigationIcon";

interface MainShellProps {
  profile?: Profile | null;
  onProfileChanged?: (profile: Profile | null) => void;
  profileSync?: React.ReactNode;
  topBanner?: React.ReactNode;
  children: React.ReactNode;
}

export function MainShell({
  profile: controlledProfile,
  onProfileChanged,
  profileSync,
  topBanner,
  children,
}: MainShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const isControlled = controlledProfile !== undefined;

  const [internalProfile, setInternalProfile] = useState<Profile | null>(controlledProfile ?? null);
  const [hydrated, setHydrated] = useState<boolean>(isControlled);
  const [authOpen, setAuthOpen] = useState(false);

  useEffect(() => {
    if (isControlled) {
      setInternalProfile(controlledProfile ?? null);
      setHydrated(true);
    }
  }, [isControlled, controlledProfile]);

  const profile = isControlled ? (controlledProfile ?? null) : internalProfile;

  const updateProfile = useCallback(
    (next: Profile | null) => {
      setInternalProfile(next);
      setHydrated(true);
      onProfileChanged?.(next);
    },
    [onProfileChanged],
  );

  const hydrateFromServer = useCallback((next: Profile | null) => {
    setInternalProfile(next);
    setHydrated(true);
  }, []);

  const profileContextValue = useMemo(
    () => ({
      profile,
      hydrated,
      setProfile: updateProfile,
      hydrateFromServer,
    }),
    [profile, hydrated, updateProfile, hydrateFromServer],
  );

  const navItems = [
    {
      href: "/",
      label: "Phòng chờ",
      icon: Compass,
      active: pathname === "/",
    },
    {
      href: "/feed",
      label: "Ảnh vui chơi",
      icon: Camera,
      active: pathname.startsWith("/feed"),
    },
    {
      href: "/my-rooms",
      label: "Phòng của tôi",
      icon: FolderHeart,
      active: pathname.startsWith("/my-rooms"),
    },
  ];

  return (
    <MainProfileContext.Provider value={profileContextValue}>
      <AuthProfileContext.Provider value={updateProfile}>
        {profileSync}
        {topBanner}
        <div className="min-h-dvh bg-[var(--bg-paper)] text-[var(--ink-primary)] pb-safe-nav md:pb-10">
          <header className="sticky top-0 z-30 border-b border-[var(--border-paper)] bg-[var(--bg-paper)]/[0.98] md:bg-[var(--bg-paper)]/95 md:backdrop-blur-sm">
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
                {navItems.map((item) => {
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={item.active ? "page" : undefined}
                      className={`inline-flex min-h-11 items-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors ${
                        item.active
                          ? "bg-[var(--ink-primary)] text-[var(--bg-paper)]"
                          : "text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
                      }`}
                    >
                      <NavigationIcon icon={item.icon} className="h-4 w-4" />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </nav>

              <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                <ThemeControls />
                <span className="mx-0.5 h-5 w-px bg-[var(--border-paper)]" aria-hidden="true" />
                <AccountMenu
                  profile={profile}
                  loading={!hydrated}
                  onLogin={() => setAuthOpen(true)}
                  onLoggedOut={() => {
                    updateProfile(null);
                    router.refresh();
                  }}
                  onProfileUpdated={(updated) => {
                    updateProfile(updated);
                    router.refresh();
                  }}
                />
              </div>
            </div>
          </header>

          <main className="mx-auto max-w-5xl px-4 pt-5 pb-6">{children}</main>

          <nav
            aria-label="Điều hướng điện thoại"
            className="fixed bottom-0 left-0 right-0 z-30 border-t border-[var(--border-paper)] bg-[var(--bg-surface)]/[0.98] md:hidden bottom-nav-safe"
          >
            <div className="mx-auto grid max-w-md grid-cols-3 gap-1 px-2 py-1.5">
              {navItems.map((item) => {
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={item.active ? "page" : undefined}
                    className={`flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-xs font-semibold transition-colors ${
                      item.active
                        ? "bg-[var(--accent-brick-soft)] text-[var(--accent-brick)]"
                        : "text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                    }`}
                  >
                    <NavigationIcon icon={item.icon} className="h-5 w-5" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </nav>

          {authOpen && (
            <AuthModal
              open={authOpen}
              title="Đăng nhập tài khoản"
              onClose={() => setAuthOpen(false)}
              onSuccess={(loggedInProfile) => {
                updateProfile(loggedInProfile);
                router.refresh();
              }}
            />
          )}
        </div>
      </AuthProfileContext.Provider>
    </MainProfileContext.Provider>
  );
}

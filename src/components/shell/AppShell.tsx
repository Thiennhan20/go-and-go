"use client";

import {
  ArrowLeft,
  Camera,
  ChevronDown,
  Settings2,
  Users,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { AuthProfileContext } from "@/components/auth/AuthProfileContext";
import { ThemeControls } from "@/components/theme/ThemeControls";

const AuthModal = dynamic(
  () => import("@/components/auth/AuthModal").then((m) => m.AuthModal),
  { ssr: false },
);
import type { GroupSwitcherItem, Profile } from "@/lib/domain/types";
import { AccountMenu } from "./AccountMenu";
import { NavigationIcon } from "./NavigationIcon";

interface AppShellProps {
  groupId: string;
  groupName: string;
  isOwner?: boolean;
  myGroups?: GroupSwitcherItem[];
  profile: Profile | null;
  children: React.ReactNode;
}

export function AppShell({
  groupId,
  groupName,
  isOwner = false,
  myGroups: initialGroups,
  profile: initialProfile,
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [profile, setProfile] = useState<Profile | null>(initialProfile);
  const [myGroups, setMyGroups] = useState<GroupSwitcherItem[]>(initialGroups ?? []);
  const [switcherLoaded, setSwitcherLoaded] = useState(Boolean(initialGroups && initialGroups.length > 0));
  const [loadingSwitcher, setLoadingSwitcher] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const roomMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setProfile(initialProfile);
    if (!initialProfile) {
      setMyGroups([]);
      setSwitcherLoaded(false);
    }
  }, [initialProfile]);

  async function loadSwitcherGroups() {
    if (!profile || switcherLoaded || loadingSwitcher) return;
    setLoadingSwitcher(true);
    try {
      const res = await fetch("/api/groups?mode=switcher", { cache: "no-store" });
      if (res.ok) {
        const json = (await res.json()) as { groups?: GroupSwitcherItem[] };
        if (Array.isArray(json.groups)) {
          setMyGroups(json.groups);
        }
        setSwitcherLoaded(true);
      }
    } catch {
      // Sẽ thử lại ở lần mở menu tiếp theo
    } finally {
      setLoadingSwitcher(false);
    }
  }

  useEffect(() => {
    if (!menuOpen) return;

    function closeRoomMenuOnOutsideClick(event: PointerEvent) {
      if (event.target instanceof Node && !roomMenuRef.current?.contains(event.target)) {
        setMenuOpen(false);
      }
    }

    document.addEventListener("pointerdown", closeRoomMenuOnOutsideClick);
    return () => document.removeEventListener("pointerdown", closeRoomMenuOnOutsideClick);
  }, [menuOpen]);

  const navItems = [
    {
      href: `/groups/${groupId}/today`,
      label: "Khoảnh khắc",
      icon: Camera,
      active: pathname.includes(`/groups/${groupId}/today`),
    },
    {
      href: `/groups/${groupId}/group`,
      label: isOwner ? "Quản lý" : "Thành viên",
      icon: isOwner ? Settings2 : Users,
      active: pathname.includes(`/groups/${groupId}/group`),
    },
  ];

  return (
    <div className="min-h-dvh bg-[var(--bg-paper)] text-[var(--ink-primary)] pb-safe-nav md:pb-10">
      <header className="sticky top-0 z-30 border-b border-[var(--border-paper)] bg-[var(--bg-paper)]/[0.98] md:bg-[var(--bg-paper)]/95 md:backdrop-blur-sm">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <Link
              href="/"
              title="Về sảnh phòng chờ"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-2 text-sm font-semibold text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
            >
              <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Phòng chờ</span>
            </Link>

            <div
              ref={roomMenuRef}
              className="relative min-w-0"
              onKeyDown={(event) => {
                if (event.key === "Escape") setMenuOpen(false);
              }}
            >
              <button
                type="button"
                onClick={() => {
                  const nextOpen = !menuOpen;
                  setMenuOpen(nextOpen);
                  if (nextOpen) {
                    void loadSwitcherGroups();
                  }
                }}
                aria-expanded={menuOpen}
                className="flex min-h-11 max-w-[180px] items-center gap-1.5 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-surface)] px-3 text-left text-sm font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] sm:max-w-[250px]"
              >
                <span className="truncate">{groupName}</span>
                <ChevronDown className="h-4 w-4 shrink-0 text-[var(--ink-secondary)]" aria-hidden="true" />
              </button>

              {menuOpen && (
                <div className="absolute left-0 top-12 z-40 w-72 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-2 shadow-lg">
                  <Link
                    href="/"
                    onClick={() => setMenuOpen(false)}
                    className="flex min-h-10 items-center rounded-xl px-2.5 text-sm font-semibold text-[var(--accent-brick)] hover:bg-[var(--bg-subtle)]"
                  >
                    ← Sảnh phòng chờ công khai
                  </Link>

                  {profile && loadingSwitcher && (
                    <>
                      <div className="my-1.5 border-t border-[var(--border-paper)]" />
                      <div className="px-2.5 py-2 text-xs text-[var(--ink-muted)]">
                        Đang tải danh sách phòng…
                      </div>
                    </>
                  )}

                  {profile && !loadingSwitcher && myGroups.length > 0 && (
                    <>
                      <div className="my-1.5 border-t border-[var(--border-paper)]" />
                      <div className="px-2.5 py-1 text-xs font-semibold text-[var(--ink-muted)]">
                        Phòng của {profile.displayName || profile.email}
                      </div>
                      <div className="max-h-52 space-y-1 overflow-y-auto">
                        {myGroups.map((item) => (
                          <Link
                            key={item.id}
                            href={`/groups/${item.id}/today`}
                            onClick={() => setMenuOpen(false)}
                            className={`flex min-h-10 items-center justify-between rounded-xl px-2.5 py-1.5 text-sm font-medium ${
                              item.id === groupId
                                ? "bg-[var(--accent-brick-soft)] font-semibold text-[var(--accent-brick)]"
                                : "text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
                            }`}
                          >
                            <span className="truncate">{item.name}</span>
                            <span className="ml-2 shrink-0 text-xs text-[var(--ink-muted)]">
                              {item.memberCount} người
                            </span>
                          </Link>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          <nav aria-label="Điều hướng trong phòng" className="hidden items-center gap-1 md:flex">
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
              onLogin={() => setAuthOpen(true)}
              onLoggedOut={() => {
                setProfile(null);
                router.refresh();
              }}
              onProfileUpdated={(updated) => {
                setProfile(updated);
                router.refresh();
              }}
            />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 pt-5 pb-6">
        <AuthProfileContext.Provider value={setProfile}>{children}</AuthProfileContext.Provider>
      </main>

      <nav
        aria-label="Điều hướng điện thoại"
        className="fixed bottom-0 left-0 right-0 z-30 border-t border-[var(--border-paper)] bg-[var(--bg-surface)]/[0.98] md:hidden bottom-nav-safe"
      >
        <div className="mx-auto grid max-w-md grid-cols-2 gap-1 px-2 py-1.5">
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
          onClose={() => setAuthOpen(false)}
          onSuccess={(p) => {
            setProfile(p);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}

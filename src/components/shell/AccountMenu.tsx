"use client";

import { LogIn, LogOut, ShieldCheck, UserRound } from "lucide-react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useEffect, useId, useRef, useState } from "react";
import { UserAvatar } from "@/components/ui/UserAvatar";

const ProfileModal = dynamic(
  () => import("@/components/profile/ProfileModal").then((m) => m.ProfileModal),
  { ssr: false },
);
import { identifyAnalyticsUser, resetAnalyticsUser } from "@/lib/analytics/client";
import type { Profile } from "@/lib/domain/types";

interface AccountMenuProps {
  profile: Profile | null;
  loading?: boolean;
  onLogin: () => void;
  onLoggedOut: () => void;
  onProfileUpdated?: (profile: Profile) => void;
}

const BUTTON_CLASS =
  "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border-paper)] bg-[var(--bg-surface)] text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-subtle)] sm:h-10 sm:w-10";

export function AccountMenu({
  profile,
  loading = false,
  onLogin,
  onLoggedOut,
  onProfileUpdated,
}: AccountMenuProps) {
  if (profile) {
    return (
      <AccountDropdown
        key={profile.id}
        profile={profile}
        onLoggedOut={onLoggedOut}
        onProfileUpdated={onProfileUpdated}
      />
    );
  }

  if (loading) {
    return (
      <span
        aria-label="Đang kiểm tra tài khoản"
        className="inline-flex h-9 w-9 shrink-0 animate-pulse rounded-full border border-[var(--border-paper)] bg-[var(--bg-subtle)] sm:h-10 sm:w-10"
      />
    );
  }

  return (
    <button
      type="button"
      aria-label="Đăng nhập"
      title="Đăng nhập"
      onClick={onLogin}
      className={BUTTON_CLASS}
    >
      <LogIn className="h-4 w-4" aria-hidden="true" />
    </button>
  );
}

function AccountDropdown({
  profile,
  onLoggedOut,
  onProfileUpdated,
}: {
  profile: Profile;
  onLoggedOut: () => void;
  onProfileUpdated?: (profile: Profile) => void;
}) {
  const [open, setOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState(false);
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const accountName = profile.displayName?.trim() || profile.email;

  useEffect(() => {
    identifyAnalyticsUser(profile.id, profile.authProvider);
  }, [profile.id, profile.authProvider]);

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
    setLoggingOut(true);
    setLogoutError(false);
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) {
        setLogoutError(true);
        return;
      }
      resetAnalyticsUser();
      setOpen(false);
      onLoggedOut();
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
          aria-label="Menu tài khoản"
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          title="Tài khoản"
          onClick={() => setOpen((previous) => !previous)}
          className={BUTTON_CLASS}
        >
          <UserAvatar name={accountName} avatarUrl={profile.avatarUrl} size="sm" className="sm:h-8 sm:w-8" />
        </button>

        {open && (
          <div
            id={menuId}
            className="absolute right-0 top-full z-40 mt-2 w-60 max-w-[calc(100dvw-2rem)] rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-2 shadow-lg"
          >
            <div className="mb-1 border-b border-[var(--border-paper)] px-2.5 pt-1.5 pb-2">
              <p className="truncate text-sm font-semibold text-[var(--ink-primary)]">{accountName}</p>
              {profile.email !== accountName && (
                <p className="truncate text-xs text-[var(--ink-secondary)]">{profile.email}</p>
              )}
              <span className="mt-1.5 inline-flex items-center rounded-full border border-[var(--border-paper)] bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-semibold text-[var(--ink-secondary)]">
                {profile.authProvider === "google" ? "Tài khoản Google" : "Tài khoản Email"}
              </span>
            </div>
            {profile.isAdmin && (
              <Link
                href="/admin"
                onClick={() => setOpen(false)}
                className="flex min-h-10 w-full items-center gap-2 rounded-xl px-2.5 text-left text-sm font-semibold text-[var(--accent-brick)] hover:bg-[var(--accent-brick-soft)]"
              >
                <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Trang quản trị</span>
              </Link>
            )}
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setProfileModalOpen(true);
              }}
              className="flex min-h-10 w-full items-center gap-2 rounded-xl px-2.5 text-left text-sm font-medium hover:bg-[var(--bg-subtle)]"
            >
              <UserRound className="h-4 w-4 text-[var(--ink-secondary)]" aria-hidden="true" />
              <span>Hồ sơ cá nhân</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              disabled={loggingOut}
              className="flex min-h-10 w-full items-center gap-2 rounded-xl px-2.5 text-left text-sm font-medium text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)] disabled:opacity-60"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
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
        open={profileModalOpen}
        profile={profile}
        onClose={() => setProfileModalOpen(false)}
        onUpdated={(updated) => onProfileUpdated?.(updated)}
      />
    </>
  );
}

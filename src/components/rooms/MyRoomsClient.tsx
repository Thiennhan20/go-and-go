"use client";

import { ArrowRight, Clock, Globe, Lock, LogIn, Plus, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { AuthModal } from "@/components/auth/AuthModal";
import { AvatarUploadButton } from "@/components/profile/AvatarUploadButton";
import { CreateRoomModal } from "@/components/rooms/CreateRoomModal";
import { useMainProfile } from "@/components/shell/MainProfileContext";
import { MyRoomsCardsSkeleton } from "@/components/shell/Skeletons";
import { useInfiniteScroll } from "@/lib/client/use-infinite-scroll";
import { formatRemaining24h, getSessionLabel } from "@/lib/domain/session-types";
import type { GroupSummary, Profile } from "@/lib/domain/types";

interface MyRoomsClientProps {
  initialProfile: Profile | null;
  initialGroups: GroupSummary[];
  initialNextCursor: string | null;
  initialHasMore: boolean;
}

export function MyRoomsClient({
  initialProfile,
  initialGroups,
  initialNextCursor,
  initialHasMore,
}: MyRoomsClientProps) {
  const router = useRouter();
  const { profile: ctxProfile, setProfile: setCtxProfile, hydrated } = useMainProfile();
  const profile = hydrated ? ctxProfile : initialProfile;

  const [groups, setGroups] = useState<GroupSummary[]>(initialGroups);
  const [nextCursor, setNextCursor] = useState<string | null>(initialNextCursor);
  const [hasMore, setHasMore] = useState<boolean>(initialHasMore);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);

  const [displayName, setDisplayName] = useState(initialProfile?.displayName || "");
  const [savingName, setSavingName] = useState(false);
  const [nameNotice, setNameNotice] = useState<string | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);

  useEffect(() => {
    setGroups(initialGroups);
    setNextCursor(initialNextCursor);
    setHasMore(initialHasMore);
  }, [initialGroups, initialNextCursor, initialHasMore]);

  useEffect(() => {
    setDisplayName(profile?.displayName || "");
    if (hydrated && !ctxProfile) {
      setGroups([]);
      setNextCursor(null);
      setHasMore(false);
    }
  }, [profile?.displayName, hydrated, ctxProfile]);

  async function refreshMyGroups() {
    const res = await fetch("/api/groups?limit=12", { cache: "no-store" });
    if (res.ok) {
      const json = (await res.json()) as {
        items?: GroupSummary[];
        groups?: GroupSummary[];
        nextCursor?: string | null;
        hasMore?: boolean;
      };
      const items = json.items ?? json.groups ?? [];
      setGroups(items);
      setNextCursor(json.nextCursor ?? null);
      setHasMore(Boolean(json.hasMore));
    }
  }

  const loadMoreGroups = useCallback(async () => {
    if (!hasMore || !nextCursor || loadingMore) return;
    setLoadingMore(true);
    setLoadMoreError(null);
    try {
      const res = await fetch(
        `/api/groups?cursor=${encodeURIComponent(nextCursor)}&limit=12`,
        { cache: "no-store" },
      );
      if (!res.ok) {
        setLoadMoreError("Không thể tải thêm phòng. Bấm để thử lại.");
        return;
      }
      const json = (await res.json()) as {
        items?: GroupSummary[];
        groups?: GroupSummary[];
        nextCursor?: string | null;
        hasMore?: boolean;
      };
      const incoming = json.items ?? json.groups ?? [];
      setGroups((prev) => {
        const seen = new Set(prev.map((g) => g.group.id));
        const merged = [...prev];
        for (const item of incoming) {
          if (!seen.has(item.group.id)) {
            seen.add(item.group.id);
            merged.push(item);
          }
        }
        return merged;
      });
      setNextCursor(json.nextCursor ?? null);
      setHasMore(Boolean(json.hasMore));
    } catch {
      setLoadMoreError("Mất kết nối khi tải thêm phòng.");
    } finally {
      setLoadingMore(false);
    }
  }, [hasMore, nextCursor, loadingMore]);

  const sentinelRef = useInfiniteScroll({
    hasMore,
    loading: loadingMore,
    onLoadMore: () => {
      void loadMoreGroups();
    },
  });

  async function handleSaveName(e: React.FormEvent) {
    e.preventDefault();
    if (!displayName.trim()) return;
    setSavingName(true);
    setNameNotice(null);
    try {
      const res = await fetch("/api/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName: displayName.trim() }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.profile) {
        setCtxProfile(json.profile as Profile);
        setNameNotice("Đã lưu tên hiển thị.");
        router.refresh();
      }
    } finally {
      setSavingName(false);
    }
  }

  return (
    <>
      <div className="space-y-5">
        <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold tracking-[-0.02em]">Hồ sơ &amp; Phòng của tôi</h1>
              <p className="mt-1 text-sm text-[var(--ink-secondary)]">
                Quản lý ảnh đại diện (R2), tên hiển thị và các phòng 24h bạn đã tạo hoặc tham gia.
              </p>
            </div>
            <button
              type="button"
              onClick={() => (profile ? setCreateOpen(true) : setAuthOpen(true))}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[var(--accent-brick)] px-4 text-sm font-semibold text-white hover:bg-[var(--accent-brick-hover)]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Tạo phòng 24h</span>
            </button>
          </div>
        </section>

        {!profile ? (
          <div className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-8 text-center space-y-4">
            <h2 className="text-lg font-bold">Bạn chưa đăng nhập</h2>
            <p className="mx-auto max-w-md text-sm text-[var(--ink-secondary)]">
              Bạn có thể xem toàn bộ phòng chờ công khai mà không cần tài khoản, hoặc đăng nhập
              bằng email để cài ảnh đại diện và quản lý phòng của mình.
            </p>
            <div className="flex flex-wrap justify-center gap-2.5">
              <button
                type="button"
                onClick={() => setAuthOpen(true)}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--accent-brick)] px-5 text-sm font-semibold text-white"
              >
                <LogIn className="h-4 w-4" aria-hidden="true" />
                <span>Đăng nhập bằng email</span>
              </button>
              <Link
                href="/"
                className="inline-flex min-h-11 items-center rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-5 text-sm font-semibold"
              >
                Xem sảnh phòng chờ
              </Link>
            </div>
          </div>
        ) : (
          <>
            <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5 space-y-4">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <AvatarUploadButton
                  profile={profile}
                  onUpdated={(updated) => {
                    setCtxProfile(updated);
                    router.refresh();
                  }}
                />
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full border border-[var(--border-paper)] bg-[var(--bg-subtle)] px-2.5 py-0.5 text-xs font-semibold text-[var(--ink-secondary)]">
                    {profile.authProvider === "google" ? "Đăng nhập Google" : "Đăng nhập Email"}
                  </span>
                  <span className="text-xs text-[var(--ink-muted)]">{profile.email}</span>
                </div>
              </div>

              <form onSubmit={handleSaveName} className="flex flex-col gap-2 sm:flex-row">
                <label htmlFor="myrooms-name-input" className="sr-only">
                  Tên hiển thị
                </label>
                <input
                  id="myrooms-name-input"
                  type="text"
                  maxLength={50}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Tên hiển thị của bạn"
                  className="min-h-11 flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-base sm:text-sm"
                />
                <button
                  type="submit"
                  disabled={savingName}
                  className="min-h-11 rounded-xl bg-[var(--ink-primary)] px-4 text-sm font-semibold text-[var(--bg-paper)]"
                >
                  {savingName ? "Đang lưu..." : "Lưu tên"}
                </button>
              </form>
              {nameNotice && (
                <p className="text-xs font-semibold text-[var(--status-finalized)]">{nameNotice}</p>
              )}
            </section>

            {groups.length === 0 ? (
              <div className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-8 text-center space-y-3">
                <h2 className="text-base font-bold">Bạn chưa tham gia phòng nào</h2>
                <p className="text-sm text-[var(--ink-secondary)]">
                  Hãy ghé sảnh phòng chờ để tham gia cùng mọi người hoặc tạo phòng mới cho riêng
                  mình.
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                  <Link
                    href="/"
                    className="inline-flex min-h-11 items-center rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-4 text-sm font-semibold"
                  >
                    Về sảnh phòng chờ
                  </Link>
                  <button
                    type="button"
                    onClick={() => setCreateOpen(true)}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[var(--accent-brick)] px-4 text-sm font-semibold text-white"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>Tạo phòng mới</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <ul className="grid gap-3 sm:grid-cols-2">
                  {groups.map((item) => {
                    const remaining = formatRemaining24h(item.group.expiresAt);
                    const isPrivate = item.group.visibility === "private";
                    return (
                      <li
                        key={item.group.id}
                        className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-4"
                      >
                        <Link
                          href={`/groups/${item.group.id}/today`}
                          className="flex flex-col justify-between gap-3"
                        >
                          <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                                    isPrivate
                                      ? "bg-[var(--ink-primary)] text-[var(--bg-paper)]"
                                      : "bg-[var(--status-finalized-soft)] text-[var(--status-finalized)]"
                                  }`}
                                >
                                  {isPrivate ? (
                                    <Lock className="h-3 w-3" aria-hidden="true" />
                                  ) : (
                                    <Globe className="h-3 w-3" aria-hidden="true" />
                                  )}
                                  <span>{isPrivate ? "Riêng tư" : "Công khai"}</span>
                                </span>
                                <span className="rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 text-xs font-semibold text-[var(--ink-secondary)]">
                                  {getSessionLabel(item.group.sessionType)}
                                </span>
                              </div>
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--ink-muted)] tabular-nums">
                                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>{remaining.label}</span>
                              </span>
                            </div>

                            <h2 className="text-base font-bold text-[var(--ink-primary)]">
                              {item.group.name}
                            </h2>
                          </div>

                          <div className="flex items-center justify-between border-t border-[var(--border-paper)] pt-2.5 text-xs text-[var(--ink-secondary)]">
                            <span className="inline-flex items-center gap-1.5 tabular-nums">
                              <Users className="h-3.5 w-3.5" aria-hidden="true" />
                              {item.memberCount} thành viên ·{" "}
                              {item.role === "owner" ? "Chủ phòng" : "Thành viên"}
                            </span>
                            <span className="inline-flex items-center gap-1 font-semibold text-[var(--accent-brick)]">
                              <span>Mở phòng</span>
                              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                            </span>
                          </div>
                        </Link>
                      </li>
                    );
                  })}
                </ul>

                {loadingMore && <MyRoomsCardsSkeleton count={2} />}

                {loadMoreError && (
                  <div className="text-center">
                    <button
                      type="button"
                      onClick={() => void loadMoreGroups()}
                      className="inline-flex min-h-10 items-center rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
                    >
                      {loadMoreError}
                    </button>
                  </div>
                )}

                {hasMore && !loadingMore && !loadMoreError && (
                  <div ref={sentinelRef} className="flex justify-center pt-1">
                    <button
                      type="button"
                      onClick={() => void loadMoreGroups()}
                      className="inline-flex min-h-10 items-center rounded-xl border border-[var(--border-paper)] bg-[var(--bg-surface)] px-4 text-xs font-semibold text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                    >
                      Xem thêm phòng
                    </button>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onSuccess={async (p) => {
          setCtxProfile(p);
          setDisplayName(p.displayName || "");
          await refreshMyGroups();
          router.refresh();
        }}
      />

      <CreateRoomModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(group) => {
          router.push(`/groups/${group.id}/today`);
          router.refresh();
        }}
      />
    </>
  );
}

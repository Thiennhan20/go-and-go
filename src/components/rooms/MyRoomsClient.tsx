"use client";

import { ArrowRight, Clock, LogIn, Plus, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { AuthModal } from "@/components/auth/AuthModal";
import { CreateRoomModal } from "@/components/rooms/CreateRoomModal";
import { useMainProfile } from "@/components/shell/MainProfileContext";
import { MyRoomsCardsSkeleton } from "@/components/shell/Skeletons";
import { RoomBadges } from "@/components/ui/RoomBadges";
import { mergeUniqueById } from "@/lib/client/pagination";
import { useInfiniteScroll } from "@/lib/client/use-infinite-scroll";
import { formatRemaining24h } from "@/lib/domain/room-expiry";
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

  const [authOpen, setAuthOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);

  useEffect(() => {
    setGroups(initialGroups);
    setNextCursor(initialNextCursor);
    setHasMore(initialHasMore);
  }, [initialGroups, initialNextCursor, initialHasMore]);

  useEffect(() => {
    if (hydrated && !ctxProfile) {
      setGroups([]);
      setNextCursor(null);
      setHasMore(false);
    }
  }, [hydrated, ctxProfile]);

  async function refreshMyGroups() {
    const res = await fetch("/api/groups?limit=12", { cache: "no-store" });
    if (res.ok) {
      const json = (await res.json()) as {
        items?: GroupSummary[];
        nextCursor?: string | null;
        hasMore?: boolean;
      };
      const items = json.items ?? [];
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
        nextCursor?: string | null;
        hasMore?: boolean;
      };
      const incoming = json.items ?? [];
      setGroups((prev) => mergeUniqueById(prev, incoming, (g) => g.group.id));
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

  return (
    <>
      <div className="space-y-4">
        {!profile ? (
          <div className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-8 text-center space-y-4">
            <h1 className="text-lg font-bold">Bạn chưa đăng nhập</h1>
            <p className="mx-auto max-w-md text-sm text-[var(--ink-secondary)]">
              Đăng nhập bằng Email hoặc Google để xem các phòng bạn đã tạo hoặc tham gia.
            </p>
            <div className="flex flex-wrap justify-center gap-2.5">
              <button
                type="button"
                onClick={() => setAuthOpen(true)}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--accent-brick)] px-5 text-sm font-semibold text-white"
              >
                <LogIn className="h-4 w-4" aria-hidden="true" />
                <span>Đăng nhập / Đăng ký</span>
              </button>
              <Link
                href="/"
                className="inline-flex min-h-11 items-center rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-5 text-sm font-semibold"
              >
                Xem sảnh phòng chờ
              </Link>
            </div>
          </div>
        ) : groups.length === 0 ? (
          <div className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-8 text-center space-y-3">
            <h1 className="text-base font-bold">Bạn chưa tham gia phòng nào</h1>
            <p className="text-sm text-[var(--ink-secondary)]">
              Hãy ghé sảnh phòng chờ để tham gia cùng mọi người hoặc tạo phòng mới cho riêng mình.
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
            <div className="flex items-center justify-between gap-2">
              <h1 className="text-lg font-bold tracking-[-0.02em] text-[var(--ink-primary)]">
                Phòng của tôi
              </h1>
              <span className="text-xs font-semibold text-[var(--ink-muted)] tabular-nums">
                {groups.length}{hasMore ? "+" : ""} phòng
              </span>
            </div>

            <ul className="grid gap-3 sm:grid-cols-2">
                  {groups.map((item) => {
                    const remaining = formatRemaining24h(item.group.expiresAt);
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
                              <RoomBadges
                                visibility={item.group.visibility}
                              />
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
      </div>

      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onSuccess={async (p) => {
          setCtxProfile(p);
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

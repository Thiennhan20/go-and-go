"use client";

import { ArrowRight, Loader2, LogIn, Pin, Plus, Search, Users, X } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useMainProfile } from "@/components/shell/MainProfileContext";
import { useAbortableRequest } from "@/lib/client/use-abortable-request";

const AuthModal = dynamic(
  () => import("@/components/auth/AuthModal").then((m) => m.AuthModal),
  { ssr: false },
);
const CreateRoomModal = dynamic(
  () => import("@/components/rooms/CreateRoomModal").then((m) => m.CreateRoomModal),
  { ssr: false },
);
import { MyRoomsCardsSkeleton } from "@/components/shell/Skeletons";
import { RoomBadges } from "@/components/ui/RoomBadges";
import { mergeUniqueById } from "@/lib/client/pagination";
import { useInfiniteScroll } from "@/lib/client/use-infinite-scroll";
import type { GroupSummary, Profile } from "@/lib/domain/types";

interface MyRoomsClientProps {
  initialProfile: Profile | null;
  initialGroups: GroupSummary[];
  initialNextCursor: string | null;
  initialHasMore: boolean;
  initialError?: string | null;
}

export function MyRoomsClient({
  initialProfile,
  initialGroups,
  initialNextCursor,
  initialHasMore,
  initialError = null,
}: MyRoomsClientProps) {
  const router = useRouter();
  const { profile: ctxProfile, setProfile: setCtxProfile, hydrated } = useMainProfile();
  const profile = hydrated ? ctxProfile : initialProfile;

  const [groups, setGroups] = useState<GroupSummary[]>(initialGroups);
  const [nextCursor, setNextCursor] = useState<string | null>(initialNextCursor);
  const [hasMore, setHasMore] = useState<boolean>(initialHasMore);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(initialError);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [pinningId, setPinningId] = useState<string | null>(null);
  const [pinError, setPinError] = useState<string | null>(null);

  const [authOpen, setAuthOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const listReq = useAbortableRequest();
  const hasInteractedFilterRef = useRef(false);

  const hasActiveFilter = Boolean(searchQuery.trim() || pinnedOnly);

  useEffect(() => {
    setGroups(initialGroups);
    setNextCursor(initialNextCursor);
    setHasMore(initialHasMore);
    setRefreshError(initialError);
  }, [initialGroups, initialNextCursor, initialHasMore, initialError]);

  useEffect(() => {
    if (hydrated && !ctxProfile) {
      setGroups([]);
      setNextCursor(null);
      setHasMore(false);
    }
  }, [hydrated, ctxProfile]);

  const fetchFilteredGroups = useCallback(
    async (qVal: string, onlyPinned: boolean) => {
      const reqState = listReq.begin();
      setRefreshing(true);
      setRefreshError(null);
      try {
        const sp = new URLSearchParams({ limit: "12" });
        if (qVal.trim()) sp.set("q", qVal.trim());
        if (onlyPinned) sp.set("pinnedOnly", "1");
        const res = await fetch(`/api/groups?${sp.toString()}`, {
          cache: "no-store",
          signal: reqState.signal,
        });
        if (!reqState.isLatest()) return;
        if (!res.ok) {
          const errJson = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
          setRefreshError(errJson.error?.message || "Không thể tải danh sách phòng của bạn.");
          return;
        }
        const json = (await res.json()) as {
          items?: GroupSummary[];
          nextCursor?: string | null;
          hasMore?: boolean;
        };
        setGroups(json.items ?? []);
        setNextCursor(json.nextCursor ?? null);
        setHasMore(Boolean(json.hasMore));
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (reqState.isLatest()) {
          setRefreshError("Mất kết nối khi tải danh sách phòng. Vui lòng thử lại.");
        }
      } finally {
        reqState.finish();
        if (reqState.isLatest()) setRefreshing(false);
      }
    },
    [listReq],
  );

  useEffect(() => {
    if (!profile) return;
    if (!hasInteractedFilterRef.current) return;
    const timer = setTimeout(() => {
      void fetchFilteredGroups(searchQuery, pinnedOnly);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchQuery, pinnedOnly, profile, fetchFilteredGroups]);

  async function refreshMyGroups() {
    await fetchFilteredGroups(searchQuery, pinnedOnly);
  }

  async function handleTogglePin(item: GroupSummary) {
    if (pinningId) return;
    const groupId = item.group.id;
    const nextPinned = !Boolean(item.isPinned);
    const snapshot = groups;
    setPinningId(groupId);
    setPinError(null);

    const optimisticTime = nextPinned ? new Date().toISOString() : null;
    setGroups((prev) => {
      const updated = prev
        .map((g) =>
          g.group.id === groupId ? { ...g, isPinned: nextPinned, pinnedAt: optimisticTime } : g,
        )
        .filter((g) => (pinnedOnly ? Boolean(g.isPinned) : true));
      return updated.sort((a, b) => {
        if (Boolean(a.isPinned) !== Boolean(b.isPinned)) {
          return a.isPinned ? -1 : 1;
        }
        if (a.isPinned && b.isPinned) {
          return (b.pinnedAt ?? "").localeCompare(a.pinnedAt ?? "");
        }
        return 0;
      });
    });

    try {
      const res = await fetch(`/api/groups/${groupId}/pin`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pinned: nextPinned }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        pinnedAt?: string | null;
        error?: { message?: string };
      };
      if (!res.ok) {
        setGroups(snapshot);
        setPinError(json.error?.message || "Không thể cập nhật trạng thái ghim phòng.");
        return;
      }
      setGroups((prev) =>
        prev.map((g) =>
          g.group.id === groupId
            ? { ...g, isPinned: Boolean(json.pinnedAt), pinnedAt: json.pinnedAt ?? null }
            : g,
        ),
      );
    } catch {
      setGroups(snapshot);
      setPinError("Mất kết nối khi ghim phòng. Vui lòng thử lại.");
    } finally {
      setPinningId(null);
    }
  }

  const loadMoreGroups = useCallback(async () => {
    if (!hasMore || !nextCursor || loadingMore) return;
    setLoadingMore(true);
    setLoadMoreError(null);
    try {
      const sp = new URLSearchParams({ cursor: nextCursor, limit: "12" });
      if (searchQuery.trim()) sp.set("q", searchQuery.trim());
      if (pinnedOnly) sp.set("pinnedOnly", "1");
      const res = await fetch(`/api/groups?${sp.toString()}`, { cache: "no-store" });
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
  }, [hasMore, nextCursor, loadingMore, searchQuery, pinnedOnly]);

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
        {refreshError && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] px-4 py-3 text-sm text-[var(--status-danger)]"
          >
            <span>{refreshError}</span>
            <button
              type="button"
              disabled={refreshing}
              onClick={() => void refreshMyGroups()}
              className="inline-flex min-h-9 shrink-0 items-center rounded-lg border border-[var(--status-danger)]/35 bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--status-danger)] hover:opacity-90 disabled:opacity-60"
            >
              {refreshing ? "Đang tải..." : "Thử lại"}
            </button>
          </div>
        )}

        {!profile ? (
          refreshError ? null : (
          <div className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-8 text-center space-y-4">
            <h1 className="text-lg font-bold">Bạn chưa đăng nhập</h1>
            <p className="mx-auto max-w-md text-sm text-[var(--ink-secondary)]">
              Đăng nhập bằng Email hoặc Google để xem các phòng bạn đã tạo hoặc tham gia.
            </p>
            <div className="flex flex-wrap justify-center gap-2.5">
              <button
                type="button"
                onClick={() => setAuthOpen(true)}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--accent-brick-solid)] px-5 text-sm font-semibold text-white hover:bg-[var(--accent-brick-solid-hover)]"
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
          )
        ) : groups.length === 0 && !hasActiveFilter ? (
          refreshError ? null : (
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
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[var(--accent-brick-solid)] px-4 text-sm font-semibold text-white hover:bg-[var(--accent-brick-solid-hover)]"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Tạo phòng mới</span>
              </button>
            </div>
          </div>
          )
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-baseline gap-2">
                <h1 className="text-lg font-bold tracking-[-0.02em] text-[var(--ink-primary)]">
                  Phòng của tôi
                </h1>
                <span className="text-xs font-semibold text-[var(--ink-muted)] tabular-nums">
                  {groups.length}{hasMore ? "+" : ""} phòng
                </span>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--accent-brick-solid)] px-3.5 text-xs font-semibold text-white hover:bg-[var(--accent-brick-solid-hover)]"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Tạo phòng mới</span>
              </button>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                {refreshing ? (
                  <Loader2
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-[var(--accent-brick)]"
                    aria-hidden="true"
                  />
                ) : (
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]"
                    aria-hidden="true"
                  />
                )}
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => {
                    hasInteractedFilterRef.current = true;
                    setSearchQuery(e.target.value);
                  }}
                  placeholder="Tìm trong phòng đã tham gia..."
                  aria-label="Tìm trong phòng đã tham gia"
                  className="min-h-10 w-full rounded-xl border border-[var(--border-paper)] bg-[var(--bg-surface)] pl-9 pr-9 text-sm"
                />
                {searchQuery && (
                  <button
                    type="button"
                    aria-label="Xóa từ khóa tìm kiếm"
                    onClick={() => {
                      hasInteractedFilterRef.current = true;
                      setSearchQuery("");
                    }}
                    className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)]"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
              <div className="flex shrink-0 gap-1.5 text-xs font-semibold">
                <button
                  type="button"
                  aria-pressed={!pinnedOnly}
                  onClick={() => {
                    hasInteractedFilterRef.current = true;
                    setPinnedOnly(false);
                  }}
                  className={`min-h-10 rounded-xl px-3 transition-colors ${
                    !pinnedOnly
                      ? "bg-[var(--ink-primary)] text-[var(--bg-paper)]"
                      : "border border-[var(--border-paper)] bg-[var(--bg-surface)] text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                  }`}
                >
                  Tất cả
                </button>
                <button
                  type="button"
                  aria-pressed={pinnedOnly}
                  onClick={() => {
                    hasInteractedFilterRef.current = true;
                    setPinnedOnly(true);
                  }}
                  className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3 transition-colors ${
                    pinnedOnly
                      ? "bg-[var(--accent-brick-solid)] text-white"
                      : "border border-[var(--border-paper)] bg-[var(--bg-surface)] text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                  }`}
                >
                  <Pin className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Đã ghim</span>
                </button>
              </div>
            </div>

            {pinError && (
              <div
                role="alert"
                className="flex items-center justify-between gap-2 rounded-xl border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] px-3.5 py-2.5 text-xs text-[var(--status-danger)]"
              >
                <span>{pinError}</span>
                <button
                  type="button"
                  onClick={() => setPinError(null)}
                  aria-label="Đóng thông báo lỗi ghim phòng"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg hover:bg-black/10"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            )}

            {groups.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[var(--border-paper)] bg-[var(--bg-surface)] p-8 text-center space-y-2.5">
                <p className="text-sm font-semibold text-[var(--ink-primary)]">
                  {pinnedOnly
                    ? "Chưa có phòng nào được ghim"
                    : "Không tìm thấy phòng phù hợp"}
                </p>
                <p className="text-xs text-[var(--ink-secondary)]">
                  {pinnedOnly
                    ? "Bấm biểu tượng ghim trên bất kỳ phòng nào để đưa lên đầu danh sách."
                    : "Thử đổi từ khóa tìm kiếm hoặc bỏ bộ lọc."}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    hasInteractedFilterRef.current = true;
                    setSearchQuery("");
                    setPinnedOnly(false);
                  }}
                  className="inline-flex min-h-9 items-center rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3.5 text-xs font-semibold hover:bg-[var(--bg-subtle)]"
                >
                  Xem tất cả phòng
                </button>
              </div>
            ) : (
            <ul className={`grid gap-3 sm:grid-cols-2 transition-opacity ${refreshing ? "opacity-60" : ""}`}>
                  {groups.map((item) => {
                    const isPinned = Boolean(item.isPinned);
                    const isPinning = pinningId === item.group.id;
                    return (
                    <li
                      key={item.group.id}
                      className={`relative overflow-hidden rounded-2xl border bg-[var(--bg-surface)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-paper)]/60 ${
                        isPinned
                          ? "border-[var(--accent-brick)]/50"
                          : "border-[var(--border-paper)]"
                      }`}
                    >
                      <button
                        type="button"
                        disabled={isPinning}
                        onClick={() => void handleTogglePin(item)}
                        aria-label={isPinned ? "Bỏ ghim phòng" : "Ghim phòng lên đầu"}
                        aria-pressed={isPinned}
                        title={isPinned ? "Bỏ ghim phòng" : "Ghim phòng lên đầu"}
                        className={`absolute right-3 top-3 z-10 flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                          isPinned
                            ? "bg-[var(--accent-brick-soft)] text-[var(--accent-brick)]"
                            : "text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
                        } disabled:opacity-60`}
                      >
                        {isPinning ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Pin className={`h-3.5 w-3.5 ${isPinned ? "fill-current" : ""}`} aria-hidden="true" />
                        )}
                      </button>

                      <Link
                        href={`/groups/${item.group.id}/today`}
                        className="flex h-full flex-col justify-between gap-3 p-4 pr-12"
                      >
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <RoomBadges
                              visibility={item.group.visibility}
                              expiresAt={item.group.expiresAt}
                              expiredLabel="Đã đóng sảnh"
                              showRemaining
                            />
                            {isPinned && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-brick-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent-brick)]">
                                Đã ghim
                              </span>
                            )}
                          </div>

                          <h2 className="break-words text-base font-bold text-[var(--ink-primary)]">
                            {item.group.name}
                          </h2>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-paper)] pt-2.5 text-xs text-[var(--ink-secondary)]">
                          <span className="inline-flex items-center gap-1.5 tabular-nums">
                            <Users className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            {item.memberCount} thành viên ·{" "}
                            {item.role === "owner" ? "Chủ phòng" : "Thành viên"}
                          </span>
                          <span className="inline-flex items-center gap-1 font-semibold text-[var(--accent-brick)]">
                            <span>Mở phòng</span>
                            <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          </span>
                        </div>
                      </Link>
                    </li>
                    );
                  })}
                </ul>
            )}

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

      {authOpen && (
        <AuthModal
          open={authOpen}
          onClose={() => setAuthOpen(false)}
          onSuccess={async (p) => {
            setCtxProfile(p);
            await refreshMyGroups();
            router.refresh();
          }}
        />
      )}

      {createOpen && (
        <CreateRoomModal
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          onCreated={(group) => {
            router.push(`/groups/${group.id}/today`);
            router.refresh();
          }}
        />
      )}
    </>
  );
}

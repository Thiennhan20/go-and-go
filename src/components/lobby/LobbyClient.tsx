"use client";

import { AlertTriangle, Plus, Sparkles } from "lucide-react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMainProfile } from "@/components/shell/MainProfileContext";
import { LobbyCardsSkeleton, RouteLoadingIndicator } from "@/components/shell/Skeletons";
import { SeasonalBanner } from "@/components/theme/SeasonalBanner";
import { SeasonalHydrator } from "@/components/theme/ThemeProvider";
import { trackEvent } from "@/lib/analytics/client";
import { mergeUniqueById } from "@/lib/client/pagination";
import {
  consumePendingAuthAction,
  type PendingAuthAction,
  savePendingAuthAction,
} from "@/lib/client/pending-auth-action";
import { useInfiniteScroll } from "@/lib/client/use-infinite-scroll";
import { useMinuteClock } from "@/lib/client/use-minute-clock";
import { isRoomExpired } from "@/lib/domain/room-expiry";

const AuthModal = dynamic(
  () => import("@/components/auth/AuthModal").then((m) => m.AuthModal),
  { ssr: false },
);
const CreateRoomModal = dynamic(
  () => import("@/components/rooms/CreateRoomModal").then((m) => m.CreateRoomModal),
  { ssr: false },
);
const PrivateRoomPasswordModal = dynamic(
  () =>
    import("@/components/rooms/PrivateRoomPasswordModal").then(
      (m) => m.PrivateRoomPasswordModal,
    ),
  { ssr: false },
);
import type {
  LobbyRoomCard as LobbyRoomCardData,
  RoomVisibility,
} from "@/lib/domain/types";
import type { ActiveSeasonalPayload } from "@/lib/seasonal/schema";
import { LobbyFilters } from "./LobbyFilters";
import { LobbyRoomCard } from "./LobbyRoomCard";

interface LobbyClientProps {
  initialRooms: LobbyRoomCardData[];
  initialNextCursor: string | null;
  initialHasMore: boolean;
  initialError?: string | null;
  serviceReady: boolean;
  initialSeasonal?: ActiveSeasonalPayload | null;
  initialBannerDismissed?: boolean;
}

const DEFAULT_FILTER_SIG = JSON.stringify({
  q: "",
  visibility: "all",
});

function buildLobbyUrl(params: {
  cursor?: string | null;
  q: string;
  visibility: RoomVisibility | "all";
  includeProfile?: boolean;
}): string {
  const sp = new URLSearchParams();
  sp.set("limit", "8");
  sp.set("includeProfile", params.includeProfile ? "1" : "0");
  if (params.cursor) sp.set("cursor", params.cursor);
  if (params.q) sp.set("q", params.q);
  if (params.visibility !== "all") sp.set("visibility", params.visibility);
  return `/api/rooms?${sp.toString()}`;
}

export function LobbyClient({
  initialRooms,
  initialNextCursor,
  initialHasMore,
  initialError = null,
  serviceReady,
  initialSeasonal,
  initialBannerDismissed = false,
}: LobbyClientProps) {
  const router = useRouter();
  const { profile, setProfile } = useMainProfile();
  const nowMs = useMinuteClock();

  const [rooms, setRooms] = useState<LobbyRoomCardData[]>(initialRooms);
  const [nextCursor, setNextCursor] = useState<string | null>(initialNextCursor);
  const [hasMore, setHasMore] = useState<boolean>(initialHasMore);

  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [visibilityFilter, setVisibilityFilter] = useState<RoomVisibility | "all">("all");

  const [loadingFilters, setLoadingFilters] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(initialError);

  const [authOpen, setAuthOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<
    | { type: "join"; groupId: string }
    | { type: "unlock"; groupId: string; groupName: string; hasPassword: boolean }
    | { type: "create" }
    | null
  >(null);
  const [unlockModalRoom, setUnlockModalRoom] = useState<{
    groupId: string;
    name: string;
    hasPassword: boolean;
  } | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [joiningId, setJoiningId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const resumedRef = useRef(false);
  const prevFilterSigRef = useRef(DEFAULT_FILTER_SIG);
  const filterAbortRef = useRef<AbortController | null>(null);
  const lastFetchedAtRef = useRef<number>(Date.now());

  const visibleRooms = useMemo(() => {
    if (nowMs === null) return rooms;
    const nowDate = new Date(nowMs);
    return rooms.filter((r) => !isRoomExpired(r.group.expiresAt, nowDate));
  }, [rooms, nowMs]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(query);
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);

  const filterSig = JSON.stringify({
    q: debouncedQuery.trim(),
    visibility: visibilityFilter,
  });

  const fetchFilteredFirstPage = useCallback(
    async (opts: { includeProfile?: boolean } = {}) => {
      filterAbortRef.current?.abort();
      const controller = new AbortController();
      filterAbortRef.current = controller;

      setLoadingFilters(true);
      setLoadMoreError(null);
      setFetchError(null);
      try {
        const res = await fetch(
          buildLobbyUrl({
            q: debouncedQuery.trim(),
            visibility: visibilityFilter,
            includeProfile: opts.includeProfile,
          }),
          { cache: "no-store", signal: controller.signal },
        );
        if (!res.ok) {
          const errJson = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
          setFetchError(errJson.error?.message || "Không thể tải danh sách phòng. Vui lòng thử lại.");
          return;
        }
        const json = (await res.json()) as {
          items?: LobbyRoomCardData[];
          nextCursor?: string | null;
          hasMore?: boolean;
        };
        const nextItems = json.items ?? [];
        lastFetchedAtRef.current = Date.now();
        setRooms(nextItems);
        setNextCursor(json.nextCursor ?? null);
        setHasMore(Boolean(json.hasMore));
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setFetchError("Mất kết nối khi tải danh sách phòng. Vui lòng thử lại.");
      } finally {
        if (filterAbortRef.current === controller) {
          setLoadingFilters(false);
        }
      }
    },
    [debouncedQuery, visibilityFilter],
  );

  useEffect(() => {
    if (filterSig === DEFAULT_FILTER_SIG) {
      setRooms(initialRooms);
      setNextCursor(initialNextCursor);
      setHasMore(initialHasMore);
      setFetchError(initialError);
      lastFetchedAtRef.current = Date.now();
    }
  }, [initialRooms, initialNextCursor, initialHasMore, initialError, filterSig]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastFetchedAtRef.current > 60_000) {
        void fetchFilteredFirstPage();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [fetchFilteredFirstPage]);

  useEffect(() => {
    if (filterSig === prevFilterSigRef.current) return;
    prevFilterSigRef.current = filterSig;
    void fetchFilteredFirstPage();
  }, [filterSig, fetchFilteredFirstPage]);

  useEffect(() => {
    return () => filterAbortRef.current?.abort();
  }, []);

  const loadMoreRooms = useCallback(async () => {
    if (!hasMore || !nextCursor || loadingMore || loadingFilters) return;
    const cursorSnapshot = nextCursor;
    const activeSig = filterSig;
    setLoadingMore(true);
    setLoadMoreError(null);
    try {
      const res = await fetch(
        buildLobbyUrl({
          cursor: cursorSnapshot,
          q: debouncedQuery.trim(),
          visibility: visibilityFilter,
          includeProfile: false,
        }),
        { cache: "no-store" },
      );
      if (!res.ok) {
        setLoadMoreError("Không thể tải thêm phòng. Bấm để thử lại.");
        return;
      }
      const json = (await res.json()) as {
        items?: LobbyRoomCardData[];
        nextCursor?: string | null;
        hasMore?: boolean;
      };
      if (prevFilterSigRef.current !== activeSig) return;
      const incoming = json.items ?? [];
      setRooms((prev) => mergeUniqueById(prev, incoming, (r) => r.group.id));
      setNextCursor(json.nextCursor ?? null);
      setHasMore(Boolean(json.hasMore));
    } catch {
      setLoadMoreError("Mất kết nối khi tải thêm phòng.");
    } finally {
      setLoadingMore(false);
    }
  }, [
    hasMore,
    nextCursor,
    loadingMore,
    loadingFilters,
    filterSig,
    debouncedQuery,
    visibilityFilter,
  ]);

  const sentinelRef = useInfiniteScroll({
    hasMore,
    loading: loadingMore || loadingFilters,
    onLoadMore: () => {
      void loadMoreRooms();
    },
  });

  const executeJoin = useCallback(
    async (groupId: string) => {
      setJoiningId(groupId);
      setErrorMessage(null);
      try {
        const res = await fetch(`/api/groups/${groupId}/join`, { method: "POST" });
        const data = await res.json().catch(() => ({}));
        if (res.status === 401) {
          setPendingAction({ type: "join", groupId });
          setAuthOpen(true);
          return;
        }
        if (!res.ok) {
          setErrorMessage(data.error?.message || "Không thể tham gia phòng này.");
          return;
        }
        trackEvent("room_joined", { via: "public_lobby" });
        router.push(`/groups/${groupId}/today`);
        router.refresh();
      } catch {
        setErrorMessage("Mất kết nối khi tham gia phòng. Vui lòng thử lại.");
      } finally {
        setJoiningId(null);
      }
    },
    [router],
  );

  useEffect(() => {
    if (!profile || resumedRef.current) return;
    const pending = consumePendingAuthAction(
      (
        a,
      ): a is Extract<
        PendingAuthAction,
        { type: "create_room" | "join_room" | "unlock_private_room" }
      > =>
        (a.type === "create_room" && a.source === "lobby") ||
        (a.type === "join_room" && a.source === "lobby") ||
        (a.type === "unlock_private_room" && a.source === "lobby"),
    );
    if (!pending) return;
    resumedRef.current = true;
    if (pending.type === "create_room") {
      setCreateOpen(true);
    } else if (pending.type === "unlock_private_room") {
      setUnlockModalRoom({
        groupId: pending.groupId,
        name: pending.groupName,
        hasPassword: pending.hasPassword,
      });
    } else {
      void executeJoin(pending.groupId);
    }
  }, [profile, executeJoin]);

  function handleJoinClick(room: LobbyRoomCardData) {
    if (room.isMember) {
      router.push(`/groups/${room.group.id}/today`);
      return;
    }
    if (room.group.visibility === "private") {
      if (isRoomExpired(room.group.expiresAt)) {
        setErrorMessage("Phòng này đã đóng trên sảnh công khai. Bạn cần link mời từ chủ phòng.");
        return;
      }
      const target = {
        groupId: room.group.id,
        name: room.group.name,
        hasPassword: Boolean(room.group.hasPassword),
      };
      if (!profile) {
        setPendingAction({
          type: "unlock",
          groupId: target.groupId,
          groupName: target.name,
          hasPassword: target.hasPassword,
        });
        setAuthOpen(true);
        return;
      }
      setUnlockModalRoom(target);
      return;
    }
    if (!profile) {
      setPendingAction({ type: "join", groupId: room.group.id });
      setAuthOpen(true);
      return;
    }
    void executeJoin(room.group.id);
  }

  function handleCreateClick() {
    if (!profile) {
      setPendingAction({ type: "create" });
      setAuthOpen(true);
      return;
    }
    setCreateOpen(true);
  }

  return (
    <>
      <SeasonalHydrator initialSeasonal={initialSeasonal} />
      <div className="space-y-5">
        {!serviceReady && (
          <div
            role="status"
            className="flex items-start gap-3 rounded-2xl border border-[var(--status-warning)]/30 bg-[var(--status-warning-soft)] p-4 text-sm text-[var(--status-warning)]"
          >
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <div className="space-y-1">
              <div className="font-bold">Hệ thống đang tạm bảo trì kết nối</div>
              <p className="text-xs leading-relaxed">
                Một số tính năng tạo phòng hoặc tải ảnh tạm thời chưa sẵn sàng. Vui lòng thử lại sau
                ít phút.
              </p>
            </div>
          </div>
        )}

        <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <h1 className="text-2xl font-bold tracking-[-0.02em] text-[var(--ink-primary)] sm:text-3xl">
                Phòng chia sẻ khoảnh khắc
              </h1>
              <p className="max-w-2xl text-sm text-[var(--ink-secondary)]">
                Mở phòng 24h, chia sẻ khoảnh khắc và trò chuyện cùng bạn bè.
              </p>
            </div>
            <button
              type="button"
              onClick={handleCreateClick}
              className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-[var(--accent-brick-solid)] px-5 text-sm font-semibold text-white hover:bg-[var(--accent-brick-solid-hover)]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Tạo phòng 24h</span>
            </button>
          </div>

          <LobbyFilters
            query={query}
            visibilityFilter={visibilityFilter}
            loading={loadingFilters}
            onQueryChange={setQuery}
            onVisibilityFilterChange={setVisibilityFilter}
          />
        </section>

        <SeasonalBanner
          initialSeasonal={initialSeasonal}
          initialDismissed={initialBannerDismissed}
        />

        {fetchError && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] px-4 py-3 text-sm text-[var(--status-danger)]"
          >
            <span>{fetchError}</span>
            <button
              type="button"
              onClick={() => void fetchFilteredFirstPage()}
              className="inline-flex min-h-9 shrink-0 items-center rounded-lg border border-[var(--status-danger)]/35 bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--status-danger)] hover:opacity-90"
            >
              Thử lại
            </button>
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="rounded-xl border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] px-4 py-3 text-sm text-[var(--status-danger)]"
          >
            {errorMessage}
          </div>
        )}

        {visibleRooms.length === 0 ? (
          loadingFilters ? (
            <RouteLoadingIndicator minHeightClass="py-12" label="Đang tìm phòng…" />
          ) : fetchError ? null : (
          <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-8 text-center space-y-3">
            <Sparkles className="mx-auto h-7 w-7 text-[var(--accent-brick)]" aria-hidden="true" />
            <h2 className="text-lg font-bold">Chưa có phòng nào phù hợp</h2>
            <p className="text-sm text-[var(--ink-secondary)]">
              Hãy thử đổi bộ lọc hoặc mở phòng 24 giờ để chia sẻ khoảnh khắc và trò chuyện cùng bạn bè.
            </p>
            <button
              type="button"
              onClick={handleCreateClick}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[var(--accent-brick-solid)] px-5 text-sm font-semibold text-white hover:bg-[var(--accent-brick-solid-hover)]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Tạo phòng ngay</span>
            </button>
          </section>
          )
        ) : (
          <div className="space-y-4">
            <ul
              className={`grid gap-4 sm:grid-cols-2 transition-opacity ${
                loadingFilters ? "pointer-events-none opacity-60" : "opacity-100"
              }`}
            >
              {visibleRooms.map((room, idx) => (
                <LobbyRoomCard
                  key={room.group.id}
                  room={room}
                  index={idx}
                  joiningId={joiningId}
                  onJoinClick={handleJoinClick}
                />
              ))}
            </ul>

            {loadingMore && <LobbyCardsSkeleton count={2} />}

            {loadMoreError && (
              <div className="text-center">
                <button
                  type="button"
                  onClick={() => void loadMoreRooms()}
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
                  onClick={() => void loadMoreRooms()}
                  className="inline-flex min-h-10 items-center rounded-xl border border-[var(--border-paper)] bg-[var(--bg-surface)] px-4 text-xs font-semibold text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                >
                  Xem thêm phòng
                </button>
              </div>
            )}

            {!hasMore && (
              <p className="pt-1 text-center text-xs text-[var(--ink-muted)]">
                Đã hiển thị hết các phòng hiện có.
              </p>
            )}
          </div>
        )}
      </div>

      {authOpen && (
        <AuthModal
          open={authOpen}
          title={
            pendingAction?.type === "create"
              ? "Đăng nhập để tạo phòng mới"
              : pendingAction?.type === "unlock"
                ? "Đăng nhập để mở khóa phòng"
                : "Đăng nhập để tham gia phòng"
          }
          onClose={() => {
            setAuthOpen(false);
            setPendingAction(null);
          }}
          onBeforeOAuth={() => {
            if (pendingAction?.type === "join") {
              savePendingAuthAction({
                type: "join_room",
                groupId: pendingAction.groupId,
                source: "lobby",
              });
            } else if (pendingAction?.type === "unlock") {
              savePendingAuthAction({
                type: "unlock_private_room",
                groupId: pendingAction.groupId,
                groupName: pendingAction.groupName,
                hasPassword: pendingAction.hasPassword,
                source: "lobby",
              });
            } else if (pendingAction?.type === "create") {
              savePendingAuthAction({ type: "create_room", source: "lobby" });
            }
          }}
          onSuccess={async (loggedInProfile) => {
            setProfile(loggedInProfile);
            const action = pendingAction;
            setPendingAction(null);
            if (action?.type === "join") {
              await executeJoin(action.groupId);
            } else if (action?.type === "unlock") {
              setUnlockModalRoom({
                groupId: action.groupId,
                name: action.groupName,
                hasPassword: action.hasPassword,
              });
              await fetchFilteredFirstPage();
            } else if (action?.type === "create") {
              setCreateOpen(true);
              await fetchFilteredFirstPage();
            } else {
              await fetchFilteredFirstPage();
            }
          }}
        />
      )}

      {unlockModalRoom && (
        <PrivateRoomPasswordModal
          room={unlockModalRoom}
          onClose={() => setUnlockModalRoom(null)}
          onUnlocked={(groupId) => {
            setUnlockModalRoom(null);
            router.push(`/groups/${groupId}/today`);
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
          }}
        />
      )}
    </>
  );
}

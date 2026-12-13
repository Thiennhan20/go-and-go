"use client";

import { AlertTriangle, Plus, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AuthModal } from "@/components/auth/AuthModal";
import { CreateRoomModal } from "@/components/rooms/CreateRoomModal";
import { MainShell } from "@/components/shell/MainShell";
import {
  consumePendingAuthAction,
  type PendingAuthAction,
  savePendingAuthAction,
} from "@/lib/client/pending-auth-action";
import { trackEvent } from "@/lib/analytics/client";
import type {
  LobbyRoomCard as LobbyRoomCardData,
  Profile,
  RoomVisibility,
  SessionType,
} from "@/lib/domain/types";
import { LobbyFilters } from "./LobbyFilters";
import { LobbyRoomCard } from "./LobbyRoomCard";

interface LobbyClientProps {
  initialRooms: LobbyRoomCardData[];
  initialProfile: Profile | null;
  supabaseConfigured: boolean;
  r2Configured: boolean;
}

export function LobbyClient({
  initialRooms,
  initialProfile,
  supabaseConfigured,
  r2Configured,
}: LobbyClientProps) {
  const router = useRouter();
  const [rooms, setRooms] = useState<LobbyRoomCardData[]>(initialRooms);
  const [profile, setProfile] = useState<Profile | null>(initialProfile);

  const [query, setQuery] = useState("");
  const [sessionFilter, setSessionFilter] = useState<SessionType | "all">("all");
  const [visibilityFilter, setVisibilityFilter] = useState<RoomVisibility | "all">("all");
  const [showExpired, setShowExpired] = useState(false);

  const [authOpen, setAuthOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<
    { type: "join"; groupId: string } | { type: "create" } | null
  >(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [joiningId, setJoiningId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const resumedRef = useRef(false);

  async function refreshRooms() {
    const res = await fetch("/api/rooms", { cache: "no-store" });
    if (res.ok) {
      const json = (await res.json()) as { rooms?: LobbyRoomCardData[]; profile?: Profile | null };
      if (json.rooms) setRooms(json.rooms);
      if (json.profile !== undefined) setProfile(json.profile);
    }
  }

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
      } finally {
        setJoiningId(null);
      }
    },
    [router],
  );

  useEffect(() => {
    if (!profile || resumedRef.current) return;
    const pending = consumePendingAuthAction(
      (a): a is Extract<PendingAuthAction, { type: "create_room" | "join_room" }> =>
        (a.type === "create_room" && a.source === "lobby") ||
        (a.type === "join_room" && a.source === "lobby"),
    );
    if (!pending) return;
    resumedRef.current = true;
    if (pending.type === "create_room") {
      setCreateOpen(true);
    } else {
      void executeJoin(pending.groupId);
    }
  }, [profile, executeJoin]);

  function handleJoinClick(room: LobbyRoomCardData) {
    if (room.isMember || room.group.visibility === "private") {
      router.push(`/groups/${room.group.id}/today`);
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

  const filteredRooms = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rooms.filter((r) => {
      if (!showExpired && r.isExpired) return false;
      if (sessionFilter !== "all" && r.group.sessionType !== sessionFilter) return false;
      if (visibilityFilter !== "all" && r.group.visibility !== visibilityFilter) return false;
      if (q) {
        const hay = `${r.group.name} ${r.group.description || ""} ${r.group.meetingLabel || ""} ${r.creatorName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rooms, showExpired, sessionFilter, visibilityFilter, query]);

  return (
    <MainShell profile={profile} onProfileChanged={setProfile}>
      <div className="space-y-5">
        {(!supabaseConfigured || !r2Configured) && (
          <div
            role="status"
            className="flex items-start gap-3 rounded-2xl border border-[var(--status-warning)]/30 bg-[var(--status-warning-soft)] p-4 text-sm text-[var(--status-warning)]"
          >
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <div className="space-y-1">
              <div className="font-bold">Chưa hoàn tất cấu hình kết nối Supabase / Cloudflare R2</div>
              <p className="text-xs leading-relaxed">
                {!supabaseConfigured && "Thiếu NEXT_PUBLIC_SUPABASE_URL hoặc NEXT_PUBLIC_SUPABASE_ANON_KEY. "}
                {!r2Configured &&
                  "Thiếu thông tin R2 (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME). "}
                Hãy tạo tệp <code>.env.local</code> từ <code>.env.example</code> và chạy migration{" "}
                <code>supabase/migrations/0001_init_supabase_r2.sql</code>.
              </p>
            </div>
          </div>
        )}

        <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <h1 className="text-2xl font-bold tracking-[-0.02em] text-[var(--ink-primary)] sm:text-3xl">
                Phòng chờ ăn uống &amp; vui chơi
              </h1>
              <p className="max-w-2xl text-sm text-[var(--ink-secondary)]">
                Xem tự do mọi phòng đang mở trong 24 giờ không cần đăng nhập. Muốn tham gia, tạo
                phòng hoặc đăng ảnh check-in kèm định vị thì xác minh nhanh qua email.
              </p>
            </div>
            <button
              type="button"
              onClick={handleCreateClick}
              className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-[var(--accent-brick)] px-5 text-sm font-semibold text-white hover:bg-[var(--accent-brick-hover)]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Tạo phòng 24h</span>
            </button>
          </div>

          <LobbyFilters
            query={query}
            sessionFilter={sessionFilter}
            visibilityFilter={visibilityFilter}
            showExpired={showExpired}
            onQueryChange={setQuery}
            onSessionFilterChange={setSessionFilter}
            onVisibilityFilterChange={setVisibilityFilter}
            onShowExpiredChange={setShowExpired}
          />
        </section>

        {errorMessage && (
          <div
            role="alert"
            className="rounded-xl border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] px-4 py-3 text-sm text-[var(--status-danger)]"
          >
            {errorMessage}
          </div>
        )}

        {filteredRooms.length === 0 ? (
          <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-8 text-center space-y-3">
            <Sparkles className="mx-auto h-7 w-7 text-[var(--accent-brick)]" aria-hidden="true" />
            <h2 className="text-lg font-bold">Chưa có phòng nào đang mở</h2>
            <p className="text-sm text-[var(--ink-secondary)]">
              Hãy mở phòng 24 giờ đầu tiên để rủ bạn bè đi ăn, uống cà phê hoặc tụ tập cuối ngày.
            </p>
            <button
              type="button"
              onClick={handleCreateClick}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[var(--accent-brick)] px-5 text-sm font-semibold text-white"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Tạo phòng ngay</span>
            </button>
          </section>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2">
            {filteredRooms.map((room, idx) => (
              <LobbyRoomCard
                key={room.group.id}
                room={room}
                index={idx}
                joiningId={joiningId}
                onJoinClick={handleJoinClick}
              />
            ))}
          </ul>
        )}
      </div>

      <AuthModal
        open={authOpen}
        title={
          pendingAction?.type === "create"
            ? "Đăng nhập để tạo phòng mới"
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
          } else if (action?.type === "create") {
            setCreateOpen(true);
            await refreshRooms();
          } else {
            await refreshRooms();
          }
        }}
      />

      <CreateRoomModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(group) => {
          router.push(`/groups/${group.id}/today`);
        }}
      />
    </MainShell>
  );
}

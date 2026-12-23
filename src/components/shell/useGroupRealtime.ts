"use client";

import { useEffect, useRef, useState } from "react";

const REALTIME_DEBOUNCE_MS = 450;
const VISIBILITY_REFRESH_COOLDOWN_MS = 5_000;
const TOKEN_SYNC_COOLDOWN_MS = 30_000;

export interface GroupRealtimeHandlers {
  onPollOrMembersChange: () => void;
  onPhotosChange?: () => void;
  onCommentsChange?: () => void;
}

export function useGroupRealtime(
  groupId: string,
  refreshOrHandlers: (() => void) | GroupRealtimeHandlers,
  enabled = true,
  viewerId: string | null = null,
): { onlineCount: number } {
  const handlersRef = useRef<GroupRealtimeHandlers>(
    typeof refreshOrHandlers === "function"
      ? {
          onPollOrMembersChange: refreshOrHandlers,
          onPhotosChange: refreshOrHandlers,
          onCommentsChange: refreshOrHandlers,
        }
      : {
          onPollOrMembersChange: refreshOrHandlers.onPollOrMembersChange,
          onPhotosChange:
            refreshOrHandlers.onPhotosChange ?? refreshOrHandlers.onPollOrMembersChange,
          onCommentsChange:
            refreshOrHandlers.onCommentsChange ?? refreshOrHandlers.onPollOrMembersChange,
        },
  );
  const anonKeyRef = useRef<string | null>(null);
  const [onlineCount, setOnlineCount] = useState(0);

  useEffect(() => {
    handlersRef.current =
      typeof refreshOrHandlers === "function"
        ? {
            onPollOrMembersChange: refreshOrHandlers,
            onPhotosChange: refreshOrHandlers,
            onCommentsChange: refreshOrHandlers,
          }
        : {
            onPollOrMembersChange: refreshOrHandlers.onPollOrMembersChange,
            onPhotosChange:
              refreshOrHandlers.onPhotosChange ?? refreshOrHandlers.onPollOrMembersChange,
            onCommentsChange:
              refreshOrHandlers.onCommentsChange ?? refreshOrHandlers.onPollOrMembersChange,
          };
  }, [refreshOrHandlers]);

  useEffect(() => {
    if (!groupId || !enabled) {
      setOnlineCount(0);
      return;
    }

    if (!anonKeyRef.current) {
      anonKeyRef.current =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `anon-${Math.random().toString(36).slice(2, 10)}`;
    }
    const presenceKey = viewerId || anonKeyRef.current;

    let active = true;
    let pollTimer: ReturnType<typeof setTimeout> | null = null;
    let photosTimer: ReturnType<typeof setTimeout> | null = null;
    let commentsTimer: ReturnType<typeof setTimeout> | null = null;
    let lastRefreshAt = Date.now();
    let lastTokenSyncAt = 0;
    let supabaseClient: ReturnType<
      typeof import("@/lib/supabase/client").createSupabaseBrowserClient
    > | null = null;
    let channel: ReturnType<
      ReturnType<typeof import("@/lib/supabase/client").createSupabaseBrowserClient>["channel"]
    > | null = null;

    const clearAllTimers = () => {
      if (pollTimer) {
        clearTimeout(pollTimer);
        pollTimer = null;
      }
      if (photosTimer) {
        clearTimeout(photosTimer);
        photosTimer = null;
      }
      if (commentsTimer) {
        clearTimeout(commentsTimer);
        commentsTimer = null;
      }
    };

    const triggerFullRefreshNow = () => {
      if (!active) return;
      clearAllTimers();
      lastRefreshAt = Date.now();
      handlersRef.current.onPollOrMembersChange();
    };

    const schedulePollRefresh = () => {
      if (!active) return;
      if (pollTimer) clearTimeout(pollTimer);
      pollTimer = setTimeout(() => {
        pollTimer = null;
        if (!active) return;
        lastRefreshAt = Date.now();
        handlersRef.current.onPollOrMembersChange();
      }, REALTIME_DEBOUNCE_MS);
    };

    const schedulePhotosRefresh = () => {
      if (!active) return;
      if (photosTimer) clearTimeout(photosTimer);
      photosTimer = setTimeout(() => {
        photosTimer = null;
        if (!active) return;
        lastRefreshAt = Date.now();
        (handlersRef.current.onPhotosChange ?? handlersRef.current.onPollOrMembersChange)();
      }, REALTIME_DEBOUNCE_MS);
    };

    const scheduleCommentsRefresh = () => {
      if (!active) return;
      if (commentsTimer) clearTimeout(commentsTimer);
      commentsTimer = setTimeout(() => {
        commentsTimer = null;
        if (!active) return;
        lastRefreshAt = Date.now();
        (handlersRef.current.onCommentsChange ?? handlersRef.current.onPollOrMembersChange)();
      }, REALTIME_DEBOUNCE_MS);
    };

    const syncRealtimeAuth = async (force = false) => {
      if (!supabaseClient || !active) return;
      const now = Date.now();
      if (!force && now - lastTokenSyncAt < TOKEN_SYNC_COOLDOWN_MS) return;
      lastTokenSyncAt = now;
      try {
        const res = await fetch("/api/auth/realtime-token", { cache: "no-store" });
        if (!res.ok || !active) return;
        const data = (await res.json()) as { accessToken?: string | null };
        if (data.accessToken && active) {
          await supabaseClient.realtime.setAuth(data.accessToken);
        }
      } catch {
        // Bỏ qua nếu đang mất mạng; sẽ đồng bộ lại khi kết nối phục hồi
      }
    };

    const handleReconnect = () => {
      void syncRealtimeAuth(true);
      triggerFullRefreshNow();
    };
    const handleVisibility = () => {
      if (document.visibilityState !== "visible") return;
      void syncRealtimeAuth(false);
      if (Date.now() - lastRefreshAt >= VISIBILITY_REFRESH_COOLDOWN_MS) {
        triggerFullRefreshNow();
      }
    };

    window.addEventListener("go-and-go:reconnect", handleReconnect);
    document.addEventListener("visibilitychange", handleVisibility);

    void (async () => {
      let createSupabaseBrowserClient: typeof import("@/lib/supabase/client").createSupabaseBrowserClient;
      try {
        ({ createSupabaseBrowserClient } = await import("@/lib/supabase/client"));
      } catch {
        return;
      }
      if (!active) return;

      try {
        supabaseClient = createSupabaseBrowserClient();
      } catch {
        return;
      }

      void syncRealtimeAuth(true);

      const createdChannel = supabaseClient
        .channel(`group-live-${groupId}`, {
          config: { presence: { key: presenceKey } },
        })
        .on("presence", { event: "sync" }, () => {
          if (!active) return;
          const state = createdChannel.presenceState();
          setOnlineCount(Object.keys(state).length);
        })
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "daily_polls",
            filter: `group_id=eq.${groupId}`,
          },
          schedulePollRefresh,
        )
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "poll_nominations",
            filter: `group_id=eq.${groupId}`,
          },
          schedulePollRefresh,
        )
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "poll_votes",
            filter: `group_id=eq.${groupId}`,
          },
          schedulePollRefresh,
        )
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "group_members",
            filter: `group_id=eq.${groupId}`,
          },
          schedulePollRefresh,
        )
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "lunch_photos",
            filter: `group_id=eq.${groupId}`,
          },
          schedulePhotosRefresh,
        )
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "photo_likes",
            filter: `group_id=eq.${groupId}`,
          },
          schedulePhotosRefresh,
        )
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "room_comments",
            filter: `group_id=eq.${groupId}`,
          },
          scheduleCommentsRefresh,
        )
        .subscribe((status) => {
          if (status === "SUBSCRIBED" && active) {
            void createdChannel.track({ onlineAt: new Date().toISOString() });
          }
        });

      channel = createdChannel;
    })();

    return () => {
      active = false;
      setOnlineCount(0);
      clearAllTimers();
      if (supabaseClient && channel) {
        supabaseClient.removeChannel(channel);
      }
      window.removeEventListener("go-and-go:reconnect", handleReconnect);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [groupId, enabled, viewerId]);

  return { onlineCount };
}

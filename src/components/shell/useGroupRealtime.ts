"use client";

import { useEffect, useRef, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

const REALTIME_DEBOUNCE_MS = 450;
const VISIBILITY_REFRESH_COOLDOWN_MS = 5_000;
const TOKEN_SYNC_COOLDOWN_MS = 30_000;

export function useGroupRealtime(
  groupId: string,
  onRefresh: () => void,
  enabled = true,
  viewerId: string | null = null,
): { onlineCount: number } {
  const onRefreshRef = useRef(onRefresh);
  const anonKeyRef = useRef<string | null>(null);
  const [onlineCount, setOnlineCount] = useState(0);

  useEffect(() => {
    onRefreshRef.current = onRefresh;
  }, [onRefresh]);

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
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    let lastRefreshAt = Date.now();
    let lastTokenSyncAt = 0;

    const supabase = (() => {
      try {
        return createSupabaseBrowserClient();
      } catch {
        return null;
      }
    })();

    const triggerRefreshNow = () => {
      if (!active) return;
      if (refreshTimer) {
        clearTimeout(refreshTimer);
        refreshTimer = null;
      }
      lastRefreshAt = Date.now();
      onRefreshRef.current();
    };

    const scheduleDebouncedRefresh = () => {
      if (!active) return;
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        refreshTimer = null;
        if (!active) return;
        lastRefreshAt = Date.now();
        onRefreshRef.current();
      }, REALTIME_DEBOUNCE_MS);
    };

    const syncRealtimeAuth = async (force = false) => {
      if (!supabase || !active) return;
      const now = Date.now();
      if (!force && now - lastTokenSyncAt < TOKEN_SYNC_COOLDOWN_MS) return;
      lastTokenSyncAt = now;
      try {
        const res = await fetch("/api/auth/realtime-token", { cache: "no-store" });
        if (!res.ok || !active) return;
        const data = (await res.json()) as { accessToken?: string | null };
        if (data.accessToken && active) {
          await supabase.realtime.setAuth(data.accessToken);
        }
      } catch {
        // Bỏ qua nếu đang mất mạng; sẽ đồng bộ lại khi kết nối phục hồi
      }
    };

    const handleReconnect = () => {
      void syncRealtimeAuth(true);
      triggerRefreshNow();
    };
    const handleVisibility = () => {
      if (document.visibilityState !== "visible") return;
      void syncRealtimeAuth(false);
      if (Date.now() - lastRefreshAt >= VISIBILITY_REFRESH_COOLDOWN_MS) {
        triggerRefreshNow();
      }
    };

    window.addEventListener("go-and-go:reconnect", handleReconnect);
    document.addEventListener("visibilitychange", handleVisibility);

    if (!supabase) {
      return () => {
        active = false;
        if (refreshTimer) clearTimeout(refreshTimer);
        window.removeEventListener("go-and-go:reconnect", handleReconnect);
        document.removeEventListener("visibilitychange", handleVisibility);
      };
    }

    void syncRealtimeAuth(true);

    const channel = supabase
      .channel(`group-live-${groupId}`, {
        config: { presence: { key: presenceKey } },
      })
      .on("presence", { event: "sync" }, () => {
        if (!active) return;
        const state = channel.presenceState();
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
        scheduleDebouncedRefresh,
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "poll_nominations",
          filter: `group_id=eq.${groupId}`,
        },
        scheduleDebouncedRefresh,
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "poll_votes",
          filter: `group_id=eq.${groupId}`,
        },
        scheduleDebouncedRefresh,
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "lunch_photos",
          filter: `group_id=eq.${groupId}`,
        },
        scheduleDebouncedRefresh,
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "group_members",
          filter: `group_id=eq.${groupId}`,
        },
        scheduleDebouncedRefresh,
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "photo_likes",
          filter: `group_id=eq.${groupId}`,
        },
        scheduleDebouncedRefresh,
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "room_comments",
          filter: `group_id=eq.${groupId}`,
        },
        scheduleDebouncedRefresh,
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED" && active) {
          void channel.track({ onlineAt: new Date().toISOString() });
        }
      });

    return () => {
      active = false;
      setOnlineCount(0);
      if (refreshTimer) clearTimeout(refreshTimer);
      supabase.removeChannel(channel);
      window.removeEventListener("go-and-go:reconnect", handleReconnect);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [groupId, enabled, viewerId]);

  return { onlineCount };
}

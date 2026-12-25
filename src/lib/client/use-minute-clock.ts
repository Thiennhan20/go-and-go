"use client";

import { useEffect, useState } from "react";

const TICK_INTERVAL_MS = 30_000;

type Listener = (nowMs: number) => void;

const listeners = new Set<Listener>();
let sharedInterval: ReturnType<typeof setInterval> | null = null;
let lastTickMs = 0;

function notifyAll() {
  lastTickMs = Date.now();
  for (const listener of listeners) {
    listener(lastTickMs);
  }
}

function handleVisibilityChange() {
  if (document.visibilityState === "visible") {
    notifyAll();
  }
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  if (listeners.size === 1 && typeof window !== "undefined") {
    sharedInterval = setInterval(notifyAll, TICK_INTERVAL_MS);
    document.addEventListener("visibilitychange", handleVisibilityChange);
  }

  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && sharedInterval !== null) {
      clearInterval(sharedInterval);
      sharedInterval = null;
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibilityChange);
      }
    }
  };
}

/**
 * Dùng 1 setInterval duy nhất cho toàn trang (nhịp 30 giây + visibilitychange)
 * để cập nhật thời gian còn lại của phòng mà không tạo timer riêng trên từng thẻ.
 * Trả về `null` trước khi mount trên client để tránh tuyệt đối lỗi hydration SSR.
 */
export function useMinuteClock(): number | null {
  const [nowMs, setNowMs] = useState<number | null>(null);

  useEffect(() => {
    const initial = Date.now();
    lastTickMs = initial;
    setNowMs(initial);
    return subscribe(setNowMs);
  }, []);

  return nowMs;
}


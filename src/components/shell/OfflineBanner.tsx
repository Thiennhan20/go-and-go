"use client";

import { RefreshCw, WifiOff } from "lucide-react";
import { useEffect, useState } from "react";

export function OfflineBanner() {
  const [isOffline, setIsOffline] = useState(false);

  useEffect(() => {
    const syncState = () => {
      setIsOffline(typeof navigator !== "undefined" ? !navigator.onLine : false);
    };

    syncState();

    const handleOffline = () => setIsOffline(true);
    const handleOnline = () => {
      setIsOffline(false);
      window.dispatchEvent(new CustomEvent("go-and-go:reconnect"));
    };

    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    return () => {
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
    };
  }, []);

  if (!isOffline) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="sticky top-0 z-50 border-b border-[var(--border-paper)] bg-[var(--status-warning-soft)] px-4 py-2.5 text-sm text-[var(--status-warning)]"
    >
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
        <div className="flex items-center gap-2 font-medium">
          <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Mất kết nối mạng. Khi có mạng lại, ứng dụng sẽ tự lấy trạng thái mới nhất.</span>
        </div>
        <button
          type="button"
          onClick={() => window.dispatchEvent(new CustomEvent("go-and-go:reconnect"))}
          className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--status-warning)]/30 bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--status-warning)] hover:bg-[var(--bg-subtle)]"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Thử lại</span>
        </button>
      </div>
    </div>
  );
}


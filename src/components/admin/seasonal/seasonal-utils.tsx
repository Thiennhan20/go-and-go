"use client";

import { CheckCircle2, Pin } from "lucide-react";
import type { SeasonalEventDto } from "@/lib/data/seasonal";

export const CHAT_SUGGESTIONS = [
  "Giảm mật độ thưa hơn và rơi chậm, dịu mắt hơn",
  "Đổi sang tông màu ấm sang trọng hơn, dễ nhìn trên nền tối",
  "Thêm họa tiết đặc trưng của dịp lễ này bằng SVG đơn giản",
  "Viết lại tiêu đề và lời chúc ngắn gọn, vui tươi hơn cho hội bạn",
];

export type SeasonalStatusFilter = "all" | "live" | "upcoming" | "failed" | "past";

export function formatDateVn(iso: string): string {
  try {
    return new Intl.DateTimeFormat("vi-VN", {
      timeZone: "Asia/Ho_Chi_Minh",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function toDateInputValue(iso: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Ho_Chi_Minh",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date(iso));
    const y = parts.find((p) => p.type === "year")?.value ?? "2027";
    const m = parts.find((p) => p.type === "month")?.value ?? "01";
    const d = parts.find((p) => p.type === "day")?.value ?? "01";
    return `${y}-${m}-${d}`;
  } catch {
    return "2027-01-01";
  }
}

export function getDefaultUpcomingDates(): { start: string; end: string } {
  const start = new Date();
  start.setDate(start.getDate() + 14);
  const end = new Date(start);
  end.setDate(end.getDate() + 7);
  return {
    start: toDateInputValue(start.toISOString()),
    end: toDateInputValue(end.toISOString()),
  };
}

export function dateInputToVnIso(dateStr: string): string {
  return `${dateStr}T00:00:00+07:00`;
}

export function formatRevisionSource(source: string): string {
  if (source === "admin_chat") return "Chat";
  if (source === "cron") return "Cron";
  if (source === "preset") return "Tải thủ công";
  return "Tạo mới";
}

export function formatBannerModelBadge(modelImage: string | null): string | null {
  if (!modelImage) return null;
  if (modelImage === "manual_upload") return "Tải tay";
  if (modelImage.includes("flux")) return "Flux";
  if (modelImage.includes("gemini") || modelImage.includes("banana")) return "Gemini Img";
  return "AI Img";
}

export function notifySeasonalUpdated() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("go-and-go:seasonal-updated"));
  }
}

export function EventStatusBadge({ ev }: { ev: SeasonalEventDto }) {
  if (ev.isPinned) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-brick-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent-brick)]">
        <Pin className="h-2.5 w-2.5" aria-hidden="true" />
        Đang ghim
      </span>
    );
  }
  if (ev.isLiveNow) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--status-finalized-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--status-finalized)]">
        <CheckCircle2 className="h-2.5 w-2.5" aria-hidden="true" />
        Đang phát
      </span>
    );
  }
  if (!ev.isEnabled) {
    return (
      <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[10px] font-semibold text-[var(--ink-muted)]">
        Đã tắt
      </span>
    );
  }
  if (ev.status === "ready" || ev.activeRevisionId) {
    return (
      <span className="rounded-full bg-[var(--status-finalized-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--status-finalized)]">
        Sẵn sàng
      </span>
    );
  }
  if (ev.status === "failed") {
    return (
      <span className="rounded-full bg-[var(--status-danger-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--status-danger)]">
        Lỗi ({ev.retryCount})
      </span>
    );
  }
  return (
    <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[10px] font-semibold text-[var(--ink-secondary)]">
      Đã hẹn
    </span>
  );
}


import type { SessionType } from "./types";

export interface SessionMeta {
  id: SessionType;
  label: string;
  shortLabel: string;
}

export const SESSION_TYPES: Record<SessionType, SessionMeta> = {
  morning: {
    id: "morning",
    label: "Buổi sáng",
    shortLabel: "Sáng",
  },
  lunch: {
    id: "lunch",
    label: "Buổi trưa",
    shortLabel: "Trưa",
  },
  afternoon: {
    id: "afternoon",
    label: "Buổi chiều",
    shortLabel: "Chiều",
  },
  evening: {
    id: "evening",
    label: "Buổi tối",
    shortLabel: "Tối",
  },
  hangout: {
    id: "hangout",
    label: "Vui chơi · Tự do",
    shortLabel: "Tụ tập",
  },
};

export const ALL_SESSION_TYPES: SessionMeta[] = [
  SESSION_TYPES.hangout,
  SESSION_TYPES.morning,
  SESSION_TYPES.lunch,
  SESSION_TYPES.afternoon,
  SESSION_TYPES.evening,
];

export function getSessionLabel(sessionType: SessionType): string {
  return SESSION_TYPES[sessionType]?.label ?? "Vui chơi · Tự do";
}

export function isRoomExpired(expiresAt: string, now: Date = new Date()): boolean {
  return new Date(expiresAt).getTime() <= now.getTime();
}

export function formatRemaining24h(
  expiresAt: string,
  now: Date = new Date(),
): { expired: boolean; label: string } {
  const diffMs = new Date(expiresAt).getTime() - now.getTime();
  if (diffMs <= 0) {
    return { expired: true, label: "Đã hết 24h" };
  }
  const totalMinutes = Math.floor(diffMs / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours <= 0) {
    return { expired: false, label: `Còn ${Math.max(1, minutes)} phút` };
  }
  if (minutes === 0) {
    return { expired: false, label: `Còn ${hours} giờ` };
  }
  return { expired: false, label: `Còn ${hours}g ${minutes}p` };
}


"use client";

export type PendingVoteIntent =
  | "join"
  | "manual"
  | "upload"
  | { type: "vote"; nominationId: string; currentlyVoted: boolean };

export type PendingAuthAction =
  | { type: "create_room"; source: "lobby" | "shell" }
  | { type: "join_room"; groupId: string; source: "lobby" | "room" | "group" }
  | {
      type: "unlock_private_room";
      groupId: string;
      groupName: string;
      hasPassword: boolean;
      source: "lobby";
    }
  | { type: "vote_action"; groupId: string; intent: PendingVoteIntent };

const STORAGE_KEY = "go-and-go:pending-auth-action";
const TTL_MS = 10 * 60 * 1000;

interface StoredPendingAction {
  action: PendingAuthAction;
  createdAt: number;
}

export function savePendingAuthAction(action: PendingAuthAction): void {
  if (typeof window === "undefined") return;
  try {
    const payload: StoredPendingAction = {
      action,
      createdAt: Date.now(),
    };
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Bỏ qua nếu trình duyệt chặn sessionStorage
  }
}

export function clearPendingAuthAction(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Bỏ qua
  }
}

export function consumePendingAuthAction<T extends PendingAuthAction>(
  matcher: (action: PendingAuthAction) => action is T,
): T | null;
export function consumePendingAuthAction(
  matcher: (action: PendingAuthAction) => boolean,
): PendingAuthAction | null;
export function consumePendingAuthAction(
  matcher: (action: PendingAuthAction) => boolean,
): PendingAuthAction | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredPendingAction>;
    if (
      !parsed ||
      !parsed.action ||
      typeof parsed.createdAt !== "number" ||
      Date.now() - parsed.createdAt > TTL_MS
    ) {
      window.sessionStorage.removeItem(STORAGE_KEY);
      return null;
    }
    if (!matcher(parsed.action)) {
      return null;
    }
    window.sessionStorage.removeItem(STORAGE_KEY);
    return parsed.action;
  } catch {
    return null;
  }
}


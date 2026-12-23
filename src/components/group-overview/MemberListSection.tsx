"use client";

import { Loader2, LogOut, UserMinus, Users } from "lucide-react";
import { useState } from "react";
import { UserAvatar } from "@/components/ui/UserAvatar";
import type { GroupMember, Profile } from "@/lib/domain/types";

interface MemberListSectionProps {
  members: GroupMember[];
  profile: Profile | null;
  isOwner: boolean;
  busy: string | null;
  onRemoveMember: (targetUserId: string, name: string) => void;
  onLeaveRoom: () => void;
}

export function MemberListSection({
  members,
  profile,
  isOwner,
  busy,
  onRemoveMember,
  onLeaveRoom,
}: MemberListSectionProps) {
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);

  return (
    <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5 space-y-3">
      <div className="flex items-center gap-2">
        <Users className="h-5 w-5 text-[var(--ink-primary)]" aria-hidden="true" />
        <h2 className="text-lg font-bold">Thành viên ({members.length})</h2>
      </div>

      <ul className="divide-y divide-[var(--border-paper)]">
        {members.map((m) => {
          const isRemoving = busy === `remove_${m.userId}`;
          const isConfirmingRemove = confirmRemoveId === m.userId;
          const isSelf = Boolean(profile && m.userId === profile.id);

          return (
            <li
              key={m.id}
              className="flex flex-wrap items-center justify-between gap-2.5 py-3"
            >
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <UserAvatar name={m.displayName} avatarUrl={m.avatarUrl} size="md" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate font-semibold text-[var(--ink-primary)]">
                      {m.displayName}
                    </span>
                    {isSelf && (
                      <span className="shrink-0 whitespace-nowrap text-xs text-[var(--ink-muted)]">
                        (Bạn)
                      </span>
                    )}
                    <span
                      className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        m.role === "owner"
                          ? "bg-[var(--accent-brick-soft)] text-[var(--accent-brick)]"
                          : "bg-[var(--bg-subtle)] text-[var(--ink-secondary)]"
                      }`}
                    >
                      {m.role === "owner" ? "Chủ phòng" : "Thành viên"}
                    </span>
                  </div>
                </div>
              </div>

              {isOwner && profile && !isSelf && (
                isConfirmingRemove ? (
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isRemoving}
                      onClick={() => {
                        setConfirmRemoveId(null);
                        onRemoveMember(m.userId, m.displayName);
                      }}
                      className="inline-flex min-h-10 items-center gap-1 rounded-xl bg-[var(--status-danger-solid)] px-3 text-xs font-semibold text-white hover:bg-[var(--status-danger-solid-hover)] disabled:opacity-60"
                    >
                      {isRemoving && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                      <span>{isRemoving ? "Đang gỡ..." : "Xác nhận gỡ"}</span>
                    </button>
                    <button
                      type="button"
                      disabled={isRemoving}
                      onClick={() => setConfirmRemoveId(null)}
                      className="inline-flex min-h-10 items-center rounded-xl border border-[var(--border-strong)] px-3 text-xs font-semibold text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                    >
                      Hủy
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={isRemoving}
                    aria-label={`Gỡ ${m.displayName} khỏi phòng`}
                    onClick={() => setConfirmRemoveId(m.userId)}
                    className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl border border-[var(--border-paper)] px-3 text-xs font-semibold text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)] disabled:opacity-60"
                  >
                    <UserMinus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Gỡ</span>
                  </button>
                )
              )}

              {!isOwner && isSelf && (
                confirmLeave ? (
                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busy === "leave_room"}
                      onClick={onLeaveRoom}
                      className="inline-flex min-h-10 items-center gap-1 rounded-xl bg-[var(--status-danger-solid)] px-3 text-xs font-semibold text-white hover:bg-[var(--status-danger-solid-hover)] disabled:opacity-60"
                    >
                      {busy === "leave_room" && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      )}
                      <span>{busy === "leave_room" ? "Đang rời..." : "Xác nhận rời"}</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy === "leave_room"}
                      onClick={() => setConfirmLeave(false)}
                      className="inline-flex min-h-10 items-center rounded-xl border border-[var(--border-strong)] px-3 text-xs font-semibold text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                    >
                      Hủy
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmLeave(true)}
                    className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl border border-[var(--border-paper)] px-3 text-xs font-semibold text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)]"
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Rời phòng</span>
                  </button>
                )
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

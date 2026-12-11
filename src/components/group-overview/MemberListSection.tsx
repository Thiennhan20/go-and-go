"use client";

import { UserMinus, Users } from "lucide-react";
import { UserAvatar } from "@/components/ui/UserAvatar";
import type { GroupMember, Profile } from "@/lib/domain/types";

interface MemberListSectionProps {
  members: GroupMember[];
  profile: Profile | null;
  isMember: boolean;
  isOwner: boolean;
  busy: string | null;
  onRemoveMember: (targetUserId: string, name: string) => void;
}

export function MemberListSection({
  members,
  profile,
  isMember,
  isOwner,
  busy,
  onRemoveMember,
}: MemberListSectionProps) {
  return (
    <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5 space-y-3">
      <div className="flex items-center gap-2">
        <Users className="h-5 w-5 text-[var(--ink-primary)]" aria-hidden="true" />
        <h2 className="text-lg font-bold">Thành viên ({members.length})</h2>
      </div>

      <ul className="divide-y divide-[var(--border-paper)]">
        {members.map((m) => (
          <li key={m.id} className="flex items-center justify-between gap-3 py-3">
            <div className="flex min-w-0 items-center gap-3">
              <UserAvatar name={m.displayName} avatarUrl={m.avatarUrl} size="md" />
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="truncate font-semibold text-[var(--ink-primary)]">
                    {m.displayName}
                  </span>
                  {profile && m.userId === profile.id && (
                    <span className="text-xs text-[var(--ink-muted)]">(Bạn)</span>
                  )}
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      m.role === "owner"
                        ? "bg-[var(--accent-brick-soft)] text-[var(--accent-brick)]"
                        : "bg-[var(--bg-subtle)] text-[var(--ink-secondary)]"
                    }`}
                  >
                    {m.role === "owner" ? "Chủ phòng" : "Thành viên"}
                  </span>
                </div>
                {isMember && m.email && (
                  <div className="truncate text-xs text-[var(--ink-muted)]">{m.email}</div>
                )}
              </div>
            </div>

            {isOwner && profile && m.userId !== profile.id && (
              <button
                type="button"
                disabled={busy === `remove_${m.userId}`}
                onClick={() => onRemoveMember(m.userId, m.displayName)}
                className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl border border-[var(--border-paper)] px-3 text-xs font-semibold text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)]"
              >
                <UserMinus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Gỡ</span>
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}


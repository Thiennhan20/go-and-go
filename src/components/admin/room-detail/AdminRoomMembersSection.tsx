"use client";

import { Check, Copy, Crown, Link2, Plus, UserMinus, Users } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { UserAvatar } from "@/components/ui/UserAvatar";
import type { AdminRoomDetailDto } from "@/lib/data/admin";

export interface PendingRoomConfirmAction {
  title: string;
  description: string;
  confirmLabel: string;
  run: () => Promise<void>;
}

interface AdminRoomMembersSectionProps {
  detail: AdminRoomDetailDto;
  busy: string | null;
  formatVnDateTime: (iso: string) => string;
  onConfirmAction: (action: PendingRoomConfirmAction) => void;
  onRunAction: (
    actionKey: string,
    payload: Record<string, unknown>,
    successMsg: string,
  ) => Promise<void>;
}

export function AdminRoomMembersSection({
  detail,
  busy,
  formatVnDateTime,
  onConfirmAction,
  onRunAction,
}: AdminRoomMembersSectionProps) {
  const [copiedInvite, setCopiedInvite] = useState(false);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeInvite = detail.invites.find((i) => i.isActive) ?? null;

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    };
  }, []);

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <section className="space-y-3 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
        <h2 className="flex items-center gap-2 text-base font-bold">
          <Users className="h-4 w-4 text-[var(--accent-brick)]" aria-hidden="true" />
          <span>Thành viên ({detail.members.length})</span>
        </h2>
        <ul className="max-h-72 space-y-2 overflow-y-auto">
          {detail.members.map((m) => (
            <li
              key={m.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] px-3 py-2.5"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <UserAvatar name={m.displayName} avatarUrl={m.avatarUrl} size="sm" />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <Link
                      href={`/admin/users?q=${encodeURIComponent(m.userId)}`}
                      className="truncate text-sm font-semibold hover:text-[var(--accent-brick)] hover:underline"
                    >
                      {m.displayName}
                    </Link>
                    {m.role === "owner" && (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--status-warning-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--status-warning)]">
                        <Crown className="h-3 w-3" aria-hidden="true" />
                        Chủ
                      </span>
                    )}
                  </div>
                  <p className="truncate text-xs text-[var(--ink-muted)]">{m.email}</p>
                </div>
              </div>
              {m.role !== "owner" && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() =>
                      onConfirmAction({
                        title: "Chuyển quyền chủ phòng?",
                        description: `Quyền chủ phòng sẽ chuyển cho "${m.displayName}". Chủ phòng cũ sẽ trở thành thành viên thường.`,
                        confirmLabel: "Chuyển chủ",
                        run: () =>
                          onRunAction(
                            `owner-${m.userId}`,
                            { action: "transfer_owner", userId: m.userId },
                            `Đã chuyển chủ phòng cho ${m.displayName}.`,
                          ),
                      })
                    }
                    className="min-h-8 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-[11px] font-semibold hover:bg-[var(--bg-subtle)]"
                  >
                    Chuyển chủ
                  </button>
                  <button
                    type="button"
                    disabled={busy !== null}
                    aria-label={`Đuổi ${m.displayName}`}
                    onClick={() =>
                      onConfirmAction({
                        title: "Đuổi thành viên khỏi phòng?",
                        description: `"${m.displayName}" sẽ bị gỡ khỏi phòng này ngay lập tức.`,
                        confirmLabel: "Đuổi thành viên",
                        run: () =>
                          onRunAction(
                            `kick-${m.userId}`,
                            { action: "remove_member", userId: m.userId },
                            `Đã đuổi ${m.displayName} khỏi phòng.`,
                          ),
                      })
                    }
                    className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-[var(--status-danger-soft)] px-2.5 text-[11px] font-semibold text-[var(--status-danger)]"
                  >
                    <UserMinus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Đuổi</span>
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-3 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-bold">
            <Link2 className="h-4 w-4 text-[var(--accent-brick)]" aria-hidden="true" />
            <span>Link mời</span>
          </h2>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() =>
                void onRunAction("new_inv", { action: "create_invite" }, "Đã tạo link mời mới.")
              }
              className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-[var(--ink-primary)] px-2.5 text-[11px] font-semibold text-[var(--bg-paper)]"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Tạo mới</span>
            </button>
            <button
              type="button"
              disabled={busy !== null || !activeInvite}
              onClick={() =>
                void onRunAction("rev_inv", { action: "revoke_invites" }, "Đã thu hồi mọi link mời.")
              }
              className="min-h-8 rounded-lg bg-[var(--status-danger-soft)] px-2.5 text-[11px] font-semibold text-[var(--status-danger)] disabled:opacity-50"
            >
              Thu hồi hết
            </button>
          </div>
        </div>

        {activeInvite ? (
          <div className="space-y-2 rounded-xl border border-[var(--status-finalized)]/30 bg-[var(--status-finalized-soft)] p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold text-[var(--status-finalized)]">Link đang hoạt động</p>
              <button
                type="button"
                onClick={() => {
                  const url = `${window.location.origin}/invite/${activeInvite.token}`;
                  void navigator.clipboard?.writeText(url);
                  setCopiedInvite(true);
                  if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
                  copiedTimerRef.current = setTimeout(() => setCopiedInvite(false), 2000);
                }}
                className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-[var(--status-finalized-solid)] px-2.5 font-semibold text-white hover:bg-[var(--status-finalized-solid-hover)]"
              >
                {copiedInvite ? (
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{copiedInvite ? "Đã chép" : "Sao chép"}</span>
              </button>
            </div>
            <code className="block break-all text-[var(--ink-primary)]">
              /invite/{activeInvite.token}
            </code>
            <p className="text-[var(--ink-secondary)]">
              Hết hạn: {formatVnDateTime(activeInvite.expiresAt)}
            </p>
          </div>
        ) : (
          <p className="text-xs text-[var(--ink-muted)]">Hiện không có link mời nào đang mở.</p>
        )}
      </section>
    </div>
  );
}


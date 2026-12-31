"use client";

import { Flag, Loader2, MessageCircle, Send, Trash2 } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { useMinuteClock } from "@/lib/client/use-minute-clock";
import { formatVietnamSmartTimestamp } from "@/lib/domain/timezone";
import type { RoomComment } from "@/lib/domain/types";

interface RoomCommentsSectionProps {
  comments: RoomComment[];
  totalCount?: number;
  hasMoreOlder?: boolean;
  loadingOlder?: boolean;
  loadOlderError?: string | null;
  commentText: string;
  postingComment: boolean;
  deletingCommentId: string | null;
  onCommentTextChange: (value: string) => void;
  onSubmitComment: (e: React.FormEvent) => void;
  onDeleteComment: (commentId: string) => void;
  currentUserId?: string | null;
  onReportComment?: (comment: RoomComment) => void;
  onLoadOlder?: () => void;
}

export function RoomCommentsSection({
  comments,
  totalCount,
  hasMoreOlder = false,
  loadingOlder = false,
  loadOlderError,
  commentText,
  postingComment,
  deletingCommentId,
  onCommentTextChange,
  onSubmitComment,
  onDeleteComment,
  currentUserId = null,
  onReportComment,
  onLoadOlder,
}: RoomCommentsSectionProps) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const nowMs = useMinuteClock();
  const refNow = nowMs !== null ? new Date(nowMs) : undefined;
  const displayCount = totalCount ?? comments.length;
  const pendingScrollRestoreRef = useRef<number | null>(null);

  useEffect(() => {
    if (!confirmDeleteId) return;
    const target = comments.find((c) => c.id === confirmDeleteId);
    if (!target || !target.canDelete) {
      setConfirmDeleteId(null);
    }
  }, [comments, confirmDeleteId]);

  useLayoutEffect(() => {
    const prevHeight = pendingScrollRestoreRef.current;
    if (prevHeight !== null && !loadingOlder) {
      pendingScrollRestoreRef.current = null;
      const delta = document.documentElement.scrollHeight - prevHeight;
      if (delta > 0) {
        window.scrollBy(0, delta);
      }
    }
  }, [comments.length, loadingOlder]);

  return (
    <section
      id="room-comments"
      className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5 space-y-4"
    >
      <div className="flex items-center gap-2">
        <MessageCircle className="h-5 w-5 text-[var(--accent-brick)]" aria-hidden="true" />
        <h2 className="text-lg font-bold text-[var(--ink-primary)]">
          Bình luận trong phòng ({displayCount})
        </h2>
      </div>

      {comments.length === 0 ? (
        <p className="rounded-xl bg-[var(--bg-paper)] px-4 py-4 text-center text-xs text-[var(--ink-muted)]">
          Chưa có bình luận nào. Gửi vài dòng trò chuyện cùng mọi người nhé!
        </p>
      ) : (
        <div className="space-y-2.5">
          {hasMoreOlder && (
            <div className="text-center">
              <button
                type="button"
                disabled={loadingOlder}
                onClick={() => {
                  pendingScrollRestoreRef.current = document.documentElement.scrollHeight;
                  onLoadOlder?.();
                }}
                className="inline-flex min-h-10 items-center rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] px-3.5 text-xs font-semibold text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] disabled:opacity-60"
              >
                {loadingOlder ? "Đang tải bình luận cũ…" : "Xem bình luận cũ hơn"}
              </button>
              {loadOlderError && (
                <p role="alert" className="mt-1 text-xs text-[var(--status-danger)]">
                  {loadOlderError}
                </p>
              )}
            </div>
          )}

          <ul className="space-y-2.5">
            {comments.map((c) => {
              const isDeleting = deletingCommentId === c.id;
              const isConfirming = confirmDeleteId === c.id;
              return (
                <li
                  key={c.id}
                  className="flex flex-wrap items-start justify-between gap-2.5 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] px-3.5 py-2.5 sm:flex-nowrap"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-2.5">
                    <UserAvatar name={c.authorName} avatarUrl={c.authorAvatarUrl} size="sm" />
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-bold text-[var(--ink-primary)]">{c.authorName}</span>
                        <span
                          suppressHydrationWarning
                          className="text-[var(--ink-muted)] tabular-nums"
                        >
                          {formatVietnamSmartTimestamp(c.createdAt, refNow)}
                        </span>
                      </div>
                      <p className="break-words text-sm text-[var(--ink-secondary)]">{c.content}</p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-0.5">
                    {onReportComment && c.userId !== currentUserId && (
                      <button
                        type="button"
                        onClick={() => onReportComment(c)}
                        aria-label={`Báo cáo bình luận của ${c.authorName}`}
                        className="flex min-h-9 min-w-9 shrink-0 items-center justify-center rounded-xl text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] hover:text-amber-600"
                      >
                        <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                    {c.canDelete && (
                      isConfirming ? (
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => {
                              setConfirmDeleteId(null);
                              onDeleteComment(c.id);
                            }}
                            className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-[var(--status-danger-solid)] px-2.5 text-xs font-semibold text-white hover:bg-[var(--status-danger-solid-hover)] disabled:opacity-60"
                          >
                            {isDeleting && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
                            <span>Xóa</span>
                          </button>
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => setConfirmDeleteId(null)}
                            className="inline-flex min-h-9 items-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs font-semibold text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                          >
                            Hủy
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={() => setConfirmDeleteId(c.id)}
                          aria-label={`Xóa bình luận của ${c.authorName}`}
                          className="flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-xl text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--status-danger)] disabled:opacity-50"
                        >
                          {isDeleting ? (
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                          ) : (
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          )}
                        </button>
                      )
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <form onSubmit={onSubmitComment} className="flex items-center gap-2">
        <label htmlFor="room-comment-input" className="sr-only">
          Viết bình luận
        </label>
        <input
          id="room-comment-input"
          type="text"
          maxLength={500}
          value={commentText}
          onChange={(e) => onCommentTextChange(e.target.value)}
          placeholder="Viết bình luận hoặc nhắn cho cả nhóm..."
          className="min-h-11 flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3.5 text-base sm:text-sm"
        />
        <button
          type="submit"
          disabled={postingComment || !commentText.trim()}
          aria-label={postingComment ? "Đang gửi bình luận" : "Gửi bình luận"}
          className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent-brick-solid)] px-3.5 text-sm font-semibold text-white hover:bg-[var(--accent-brick-solid-hover)] disabled:opacity-50 sm:px-4"
        >
          {postingComment ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Send className="h-4 w-4" aria-hidden="true" />
          )}
          <span className="hidden sm:inline">{postingComment ? "Đang gửi..." : "Gửi"}</span>
        </button>
      </form>
    </section>
  );
}

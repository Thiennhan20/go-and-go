"use client";

import { Camera, MessageSquare, Trash2 } from "lucide-react";
import Link from "next/link";
import type { AdminRoomDetailDto } from "@/lib/data/admin";
import type { PendingRoomConfirmAction } from "./AdminRoomMembersSection";

interface AdminRoomContentSectionProps {
  detail: AdminRoomDetailDto;
  busy: string | null;
  formatVnDateTime: (iso: string) => string;
  onConfirmAction: (action: PendingRoomConfirmAction) => void;
  onDeletePhoto: (photoId: string) => Promise<void>;
  onDeleteComment: (commentId: string) => Promise<void>;
}

export function AdminRoomContentSection({
  detail,
  busy,
  formatVnDateTime,
  onConfirmAction,
  onDeletePhoto,
  onDeleteComment,
}: AdminRoomContentSectionProps) {
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <section className="space-y-3 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-bold">
            <Camera className="h-4 w-4 text-[var(--accent-brick)]" aria-hidden="true" />
            <span>Ảnh trong phòng ({detail.photos.length})</span>
          </h2>
          <Link
            href={`/admin/moderation?tab=photos&groupId=${encodeURIComponent(detail.room.id)}`}
            className="text-xs font-semibold text-[var(--accent-brick)] hover:underline"
          >
            Xem trong Kiểm duyệt →
          </Link>
        </div>
        {detail.photos.length === 0 ? (
          <p className="text-xs text-[var(--ink-muted)]">Chưa có ảnh nào.</p>
        ) : (
          <div className="grid max-h-80 grid-cols-2 gap-2.5 overflow-y-auto sm:grid-cols-3">
            {detail.photos.map((p) => (
              <div
                key={p.id}
                className="overflow-hidden rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)]"
              >
                <img
                  src={p.thumbnailUrl || p.signedUrl}
                  alt={p.caption || "Ảnh trong phòng"}
                  className="aspect-square w-full object-cover"
                />
                <div className="flex items-center justify-between gap-1 p-2">
                  <span className="truncate text-[11px] font-medium">{p.uploadedByName}</span>
                  <button
                    type="button"
                    disabled={busy === `photo-${p.id}`}
                    aria-label="Xóa ảnh"
                    onClick={() =>
                      onConfirmAction({
                        title: "Xóa ảnh này?",
                        description: `Ảnh của "${p.uploadedByName}" sẽ bị xóa vĩnh viễn khỏi DB và Cloudflare R2.`,
                        confirmLabel: "Xóa ảnh",
                        run: () => onDeletePhoto(p.id),
                      })
                    }
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--status-danger-soft)] text-[var(--status-danger)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-bold">
            <MessageSquare className="h-4 w-4 text-[var(--accent-brick)]" aria-hidden="true" />
            <span>Bình luận ({detail.comments.length})</span>
          </h2>
          <Link
            href={`/admin/moderation?tab=comments&groupId=${encodeURIComponent(detail.room.id)}`}
            className="text-xs font-semibold text-[var(--accent-brick)] hover:underline"
          >
            Xem trong Kiểm duyệt →
          </Link>
        </div>
        {detail.comments.length === 0 ? (
          <p className="text-xs text-[var(--ink-muted)]">Chưa có bình luận nào.</p>
        ) : (
          <ul className="max-h-80 space-y-2 overflow-y-auto">
            {detail.comments.map((c) => (
              <li
                key={c.id}
                className="flex items-start justify-between gap-2 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] p-3 text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="font-semibold text-[var(--ink-primary)]">{c.authorName}</p>
                  <p className="break-words text-[var(--ink-secondary)]">{c.content}</p>
                  <p className="text-[11px] tabular-nums text-[var(--ink-muted)]">
                    {formatVnDateTime(c.createdAt)}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy === `comment-${c.id}`}
                  aria-label="Xóa bình luận"
                  onClick={() =>
                    onConfirmAction({
                      title: "Xóa bình luận này?",
                      description: `Bình luận của "${c.authorName}" sẽ bị xóa vĩnh viễn.`,
                      confirmLabel: "Xóa bình luận",
                      run: () => onDeleteComment(c.id),
                    })
                  }
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--status-danger-soft)] text-[var(--status-danger)]"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}


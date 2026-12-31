"use client";

import { Camera, Film, MessageSquare, Play, RotateCcw, Trash2 } from "lucide-react";
import Link from "next/link";
import type { AdminRoomDetailDto } from "@/lib/data/admin";
import { formatMediaDuration } from "@/lib/domain/media";
import type { PendingRoomConfirmAction } from "./AdminRoomMembersSection";

interface AdminRoomContentSectionProps {
  detail: AdminRoomDetailDto;
  busy: string | null;
  isSuperAdmin: boolean;
  formatVnDateTime: (iso: string) => string;
  onConfirmAction: (action: PendingRoomConfirmAction) => void;
  onSoftDeletePhoto: (photoId: string) => Promise<void>;
  onRestorePhoto: (photoId: string) => Promise<void>;
  onHardDeletePhoto: (photoId: string) => Promise<void>;
  onSoftDeleteComment: (commentId: string) => Promise<void>;
  onRestoreComment: (commentId: string) => Promise<void>;
  onHardDeleteComment: (commentId: string) => Promise<void>;
}

export function AdminRoomContentSection({
  detail,
  busy,
  isSuperAdmin,
  formatVnDateTime,
  onConfirmAction,
  onSoftDeletePhoto,
  onRestorePhoto,
  onHardDeletePhoto,
  onSoftDeleteComment,
  onRestoreComment,
  onHardDeleteComment,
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
                className={`overflow-hidden rounded-xl border bg-[var(--bg-paper)] ${
                  p.isDeleted
                    ? "border-[var(--status-danger)]/40 opacity-80"
                    : "border-[var(--border-paper)]"
                }`}
              >
                <div className="relative">
                  {p.mediaType === "video" && !p.thumbnailUrl ? (
                    <div
                      className={`flex aspect-square w-full flex-col items-center justify-center gap-1 bg-zinc-900 text-white ${p.isDeleted ? "grayscale" : ""}`}
                    >
                      <Play className="h-6 w-6 fill-current opacity-85" aria-hidden="true" />
                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold opacity-85">
                        <Film className="h-3 w-3" aria-hidden="true" />
                        <span>Video</span>
                      </span>
                    </div>
                  ) : (
                    <>
                      <img
                        src={p.thumbnailUrl || p.signedUrl}
                        alt={p.caption || (p.mediaType === "video" ? "Video trong phòng" : "Ảnh trong phòng")}
                        className={`aspect-square w-full object-cover ${p.isDeleted ? "grayscale" : ""}`}
                      />
                      {p.mediaType === "video" && (
                        <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25">
                          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-black/65 text-white">
                            <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                          </span>
                        </span>
                      )}
                    </>
                  )}
                  {p.mediaType === "video" && (
                    <span className="absolute bottom-1.5 right-1.5 rounded-md bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-white">
                      {formatMediaDuration(p.durationSeconds) || "Video"}
                    </span>
                  )}
                  {p.isDeleted && (
                    <span className="absolute bottom-1.5 left-1.5 rounded-full bg-[var(--status-danger-solid)] px-2 py-0.5 text-[10px] font-semibold text-white">
                      Đã xóa mềm
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-between gap-1 p-2">
                  <span className="truncate text-[11px] font-medium">{p.uploadedByName}</span>
                  <div className="flex shrink-0 items-center gap-1">
                    {p.isDeleted ? (
                      <>
                        <button
                          type="button"
                          disabled={busy === `photo-${p.id}`}
                          aria-label="Khôi phục ảnh"
                          onClick={() => void onRestorePhoto(p.id)}
                          className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--status-finalized-soft)] text-[var(--status-finalized)]"
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        {isSuperAdmin && (
                          <button
                            type="button"
                            disabled={busy === `photo-${p.id}`}
                            aria-label="Xóa vĩnh viễn ảnh"
                            onClick={() =>
                              onConfirmAction({
                                title: "Xóa vĩnh viễn ảnh này?",
                                description: `Ảnh của "${p.uploadedByName}" sẽ bị xóa hẳn khỏi DB và Cloudflare R2.`,
                                confirmLabel: "Xóa vĩnh viễn",
                                run: () => onHardDeletePhoto(p.id),
                              })
                            }
                            className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--status-danger-solid)] text-white"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={busy === `photo-${p.id}`}
                        aria-label="Đưa ảnh vào thùng rác"
                        onClick={() =>
                          onConfirmAction({
                            title: "Đưa ảnh vào thùng rác?",
                            description: `Ảnh của "${p.uploadedByName}" sẽ ẩn khỏi toàn bộ người dùng và có thể khôi phục sau.`,
                            confirmLabel: "Đưa vào thùng rác",
                            run: () => onSoftDeletePhoto(p.id),
                          })
                        }
                        className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--status-danger-soft)] text-[var(--status-danger)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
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
                className={`flex items-start justify-between gap-2 rounded-xl border p-3 text-xs ${
                  c.isDeleted
                    ? "border-[var(--status-danger)]/35 bg-[var(--status-danger-soft)]/30"
                    : "border-[var(--border-paper)] bg-[var(--bg-paper)]"
                }`}
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="font-semibold text-[var(--ink-primary)]">{c.authorName}</p>
                    {c.isDeleted && (
                      <span className="rounded-full bg-[var(--status-danger-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--status-danger)]">
                        Đã xóa mềm
                      </span>
                    )}
                  </div>
                  <p className="break-words text-[var(--ink-secondary)]">{c.content}</p>
                  <p className="text-[11px] tabular-nums text-[var(--ink-muted)]">
                    {formatVnDateTime(c.createdAt)}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {c.isDeleted ? (
                    <>
                      <button
                        type="button"
                        disabled={busy === `comment-${c.id}`}
                        aria-label="Khôi phục bình luận"
                        onClick={() => void onRestoreComment(c.id)}
                        className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--status-finalized-soft)] text-[var(--status-finalized)]"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      {isSuperAdmin && (
                        <button
                          type="button"
                          disabled={busy === `comment-${c.id}`}
                          aria-label="Xóa vĩnh viễn bình luận"
                          onClick={() =>
                            onConfirmAction({
                              title: "Xóa vĩnh viễn bình luận này?",
                              description: `Bình luận của "${c.authorName}" sẽ bị xóa hẳn khỏi DB.`,
                              confirmLabel: "Xóa vĩnh viễn",
                              run: () => onHardDeleteComment(c.id),
                            })
                          }
                          className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--status-danger-solid)] text-white"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={busy === `comment-${c.id}`}
                      aria-label="Đưa bình luận vào thùng rác"
                      onClick={() =>
                        onConfirmAction({
                          title: "Đưa bình luận vào thùng rác?",
                          description: `Bình luận của "${c.authorName}" sẽ ẩn khỏi người dùng và có thể khôi phục.`,
                          confirmLabel: "Đưa vào thùng rác",
                          run: () => onSoftDeleteComment(c.id),
                        })
                      }
                      className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--status-danger-soft)] text-[var(--status-danger)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

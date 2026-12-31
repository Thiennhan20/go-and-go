"use client";

import { Camera, Heart, ImagePlus, MessageCircle } from "lucide-react";
import { SignedPhotoImage } from "@/components/photos/SignedPhotoImage";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { useMinuteClock } from "@/lib/client/use-minute-clock";
import { groupItemsByVietnamDay } from "@/lib/domain/photo-day-groups";
import { formatVietnamSmartTimestamp } from "@/lib/domain/timezone";
import type { LunchPhoto } from "@/lib/domain/types";

interface RoomPhotoGalleryProps {
  groupId: string;
  photos: LunchPhoto[];
  totalCount?: number;
  hasMore?: boolean;
  loadingMore?: boolean;
  loadMoreError?: string | null;
  canUpload: boolean;
  canLike?: boolean;
  likingPhotoIds: Record<string, boolean>;
  onOpenUpload: () => void;
  onSelectPhotoIndex: (idx: number) => void;
  onSelectPhotoId?: (photoId: string) => void;
  onToggleLike: (photoId: string) => void;
  onLoadMore?: () => void;
}

export function RoomPhotoGallery({
  groupId,
  photos,
  totalCount,
  hasMore = false,
  loadingMore = false,
  loadMoreError,
  canUpload,
  canLike = true,
  likingPhotoIds,
  onOpenUpload,
  onSelectPhotoIndex,
  onSelectPhotoId,
  onToggleLike,
  onLoadMore,
}: RoomPhotoGalleryProps) {
  const nowMs = useMinuteClock();
  const refNow = nowMs !== null ? new Date(nowMs) : undefined;
  const displayCount = totalCount ?? photos.length;

  return (
    <section
      id="room-photos"
      className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[var(--ink-primary)]">
            Khoảnh khắc trong phòng ({displayCount})
          </h2>
          <p className="text-xs text-[var(--ink-secondary)]">
            Đăng nhiều ảnh &amp; video tùy thích và thả tim cho từng khoảnh khắc của nhóm.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {photos.length >= 6 && (
            <a
              href="#room-comments"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] px-3.5 text-xs font-semibold text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
            >
              <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Xuống bình luận</span>
            </a>
          )}

          {canUpload && (
            <button
              type="button"
              onClick={onOpenUpload}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--accent-brick)] px-4 text-sm font-semibold text-white hover:bg-[var(--accent-brick-hover)]"
            >
              <ImagePlus className="h-4 w-4" aria-hidden="true" />
              <span>Đăng ảnh / video</span>
            </button>
          )}
        </div>
      </div>

      {photos.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-paper)] p-8 text-center space-y-2">
          <Camera className="mx-auto h-7 w-7 text-[var(--ink-muted)]" aria-hidden="true" />
          <p className="text-sm font-semibold text-[var(--ink-primary)]">
            Chưa có ảnh hoặc video nào trong phòng
          </p>
          <p className="text-xs text-[var(--ink-secondary)]">
            Hãy là người đầu tiên chụp, chọn ảnh hoặc video đăng lên cho mọi người cùng xem.
          </p>
        </div>
      ) : (
        (() => {
          const dayGroups = groupItemsByVietnamDay(photos, refNow);
          const indexById = new Map(photos.map((p, i) => [p.id, i]));
          return (
            <div className="space-y-5">
              {dayGroups.map((day) => (
                <div key={day.dateKey} className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 border-b border-[var(--border-paper)] pb-1.5">
                    <h3
                      suppressHydrationWarning
                      className="text-xs font-bold text-[var(--ink-secondary)]"
                    >
                      {day.title}
                      {day.subtitle ? ` · ${day.subtitle}` : ""}
                    </h3>
                    <span className="text-[11px] font-medium tabular-nums text-[var(--ink-muted)]">
                      {day.items.length} mục
                    </span>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {day.items.map((photo) => {
                      const idx = indexById.get(photo.id) ?? 0;
                      return (
            <article
              key={photo.id}
              className="flex flex-col justify-between overflow-hidden rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)]"
            >
              <SignedPhotoImage
                groupId={groupId}
                photoId={photo.id}
                initialUrl={
                  photo.mediaType === "video"
                    ? photo.thumbnailUrl || ""
                    : photo.thumbnailUrl || photo.signedUrl
                }
                fallbackUrl={photo.mediaType === "video" ? undefined : photo.signedUrl}
                mediaType={photo.mediaType}
                durationSeconds={photo.durationSeconds}
                mimeType={photo.mimeType}
                alt={
                  photo.caption ||
                  (photo.mediaType === "video"
                    ? `Video của ${photo.uploadedByName}`
                    : `Ảnh của ${photo.uploadedByName}`)
                }
                openLabel={
                  photo.mediaType === "video"
                    ? `Phát video của ${photo.uploadedByName}`
                    : `Xem ảnh của ${photo.uploadedByName}`
                }
                onOpen={() => {
                  onSelectPhotoIndex(idx);
                  onSelectPhotoId?.(photo.id);
                }}
                className="h-48 w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
              />

              <div className="flex flex-1 flex-col justify-between p-3 space-y-2">
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-[var(--ink-primary)]">
                      <UserAvatar
                        name={photo.uploadedByName}
                        avatarUrl={photo.uploadedByAvatarUrl}
                        size="sm"
                      />
                      <span className="truncate">{photo.uploadedByName}</span>
                    </span>
                  </div>

                  {photo.caption && (
                    <p className="break-words text-xs leading-relaxed text-[var(--ink-secondary)]">
                      {photo.caption}
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <span
                    suppressHydrationWarning
                    className="min-w-0 truncate text-[11px] text-[var(--ink-muted)] tabular-nums"
                  >
                    {formatVietnamSmartTimestamp(photo.createdAt, refNow)}
                  </span>

                  <button
                    type="button"
                    disabled={!canLike || likingPhotoIds[photo.id]}
                    onClick={() => onToggleLike(photo.id)}
                    aria-label={photo.likedByMe ? "Bỏ thả tim ảnh" : "Thả tim ảnh"}
                    aria-pressed={photo.likedByMe}
                    className={`inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors ${
                      photo.likedByMe
                        ? "border-[var(--status-like-border)] bg-[var(--status-like-soft)] text-[var(--status-like)]"
                        : "border-[var(--border-paper)] bg-[var(--bg-surface)] text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                    } disabled:opacity-60`}
                  >
                    <Heart
                      className={`h-3.5 w-3.5 ${photo.likedByMe ? "fill-current" : ""}`}
                      aria-hidden="true"
                    />
                    <span className="tabular-nums">{photo.likeCount}</span>
                  </button>
                </div>
              </div>
            </article>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          );
        })()
      )}

      {loadingMore && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 motion-safe:animate-pulse">
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className="overflow-hidden rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)]"
            >
              <div className="h-48 w-full bg-[var(--bg-subtle)]" />
              <div className="space-y-2 p-3">
                <div className="h-4 w-28 rounded-lg bg-[var(--bg-subtle)]" />
                <div className="h-3.5 w-3/4 rounded-lg bg-[var(--bg-subtle)]" />
              </div>
            </div>
          ))}
        </div>
      )}

      {loadMoreError && (
        <div className="text-center">
          <button
            type="button"
            onClick={() => onLoadMore?.()}
            className="inline-flex min-h-10 items-center rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-4 text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
          >
            {loadMoreError}
          </button>
        </div>
      )}

      {hasMore && !loadingMore && !loadMoreError && (
        <div className="flex justify-center pt-1">
          <button
            type="button"
            onClick={() => onLoadMore?.()}
            className="inline-flex min-h-10 items-center rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] px-4 text-xs font-semibold text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
          >
            Xem thêm ảnh
          </button>
        </div>
      )}
    </section>
  );
}


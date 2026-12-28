"use client";

import { ArrowRight, Camera, ExternalLink, Heart, MapPin } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { SignedPhotoImage } from "@/components/photos/SignedPhotoImage";

const PhotoLightbox = dynamic(
  () => import("@/components/photos/PhotoLightbox").then((m) => m.PhotoLightbox),
  { ssr: false },
);
import { FeedGridSkeleton } from "@/components/shell/Skeletons";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { mergeUniqueById } from "@/lib/client/pagination";
import { useInfiniteScroll } from "@/lib/client/use-infinite-scroll";
import { formatVietnamDateLabel, formatVietnamTime } from "@/lib/domain/timezone";
import type { PublicPhotoFeedItem } from "@/lib/domain/types";

interface FeedClientProps {
  initialItems: PublicPhotoFeedItem[];
  initialNextCursor: string | null;
  initialHasMore: boolean;
  initialError?: string | null;
}

export function FeedClient({
  initialItems,
  initialNextCursor,
  initialHasMore,
  initialError = null,
}: FeedClientProps) {
  const router = useRouter();
  const [items, setItems] = useState<PublicPhotoFeedItem[]>(initialItems);
  const [nextCursor, setNextCursor] = useState<string | null>(initialNextCursor);
  const [hasMore, setHasMore] = useState<boolean>(initialHasMore);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [activePhotoId, setActivePhotoId] = useState<string | null>(null);
  const [likingPhotoIds, setLikingPhotoIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setItems(initialItems);
    setNextCursor(initialNextCursor);
    setHasMore(initialHasMore);
  }, [initialItems, initialNextCursor, initialHasMore]);

  const loadMore = useCallback(async () => {
    if (!hasMore || !nextCursor || loadingMore) return;
    setLoadingMore(true);
    setLoadMoreError(null);
    try {
      const res = await fetch(
        `/api/feed/photos?cursor=${encodeURIComponent(nextCursor)}&limit=12`,
        { cache: "no-store" },
      );
      if (!res.ok) {
        setLoadMoreError("Không thể tải thêm ảnh. Bấm để thử lại.");
        return;
      }
      const json = (await res.json()) as {
        items?: PublicPhotoFeedItem[];
        nextCursor?: string | null;
        hasMore?: boolean;
      };
      const incoming = json.items ?? [];
      setItems((prev) => mergeUniqueById(prev, incoming, (i) => i.photo.id));
      setNextCursor(json.nextCursor ?? null);
      setHasMore(Boolean(json.hasMore));
    } catch {
      setLoadMoreError("Mất kết nối khi tải thêm ảnh.");
    } finally {
      setLoadingMore(false);
    }
  }, [hasMore, nextCursor, loadingMore]);

  const sentinelRef = useInfiniteScroll({
    hasMore,
    loading: loadingMore,
    onLoadMore: () => {
      void loadMore();
    },
  });

  const allPhotos = items.map((i) => i.photo);

  async function handleDeletePhoto(photoId: string) {
    const target = items.find((i) => i.photo.id === photoId);
    if (!target) return;
    const res = await fetch(`/api/groups/${target.groupId}/photos/${photoId}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      throw new Error(json.error?.message || "Không thể xóa ảnh. Vui lòng thử lại.");
    }
    setItems((prev) => prev.filter((i) => i.photo.id !== photoId));
  }

  async function handleToggleLike(photoId: string) {
    const target = items.find((i) => i.photo.id === photoId);
    if (!target || likingPhotoIds[photoId]) return;

    const prevLiked = target.photo.likedByMe;
    const prevCount = target.photo.likeCount;
    setLikingPhotoIds((prev) => ({ ...prev, [photoId]: true }));
    setItems((prev) =>
      prev.map((it) =>
        it.photo.id === photoId
          ? {
              ...it,
              photo: {
                ...it.photo,
                likedByMe: !prevLiked,
                likeCount: Math.max(0, prevCount + (prevLiked ? -1 : 1)),
              },
            }
          : it,
      ),
    );
    try {
      const res = await fetch(`/api/groups/${target.groupId}/photos/${photoId}/like`, {
        method: "POST",
      });
      if (res.ok) {
        const json = (await res.json()) as { liked?: boolean; likeCount?: number };
        setItems((prev) =>
          prev.map((it) =>
            it.photo.id === photoId
              ? {
                  ...it,
                  photo: {
                    ...it.photo,
                    likedByMe: Boolean(json.liked),
                    likeCount: Number(json.likeCount ?? 0),
                  },
                }
              : it,
          ),
        );
      } else {
        setItems((prev) =>
          prev.map((it) =>
            it.photo.id === photoId
              ? { ...it, photo: { ...it.photo, likedByMe: prevLiked, likeCount: prevCount } }
              : it,
          ),
        );
        const errJson = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
        setActionError(errJson.error?.message || "Không thể thả tim lúc này. Vui lòng thử lại.");
      }
    } catch {
      setItems((prev) =>
        prev.map((it) =>
          it.photo.id === photoId
            ? { ...it, photo: { ...it.photo, likedByMe: prevLiked, likeCount: prevCount } }
            : it,
        ),
      );
      setActionError("Mất kết nối khi thả tim. Vui lòng thử lại.");
    } finally {
      setLikingPhotoIds((prev) => {
        const copy = { ...prev };
        delete copy[photoId];
        return copy;
      });
    }
  }

  return (
    <>
      {initialError && (
        <div
          role="alert"
          className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] px-4 py-3 text-sm text-[var(--status-danger)]"
        >
          <span>{initialError}</span>
          <button
            type="button"
            onClick={() => router.refresh()}
            className="inline-flex min-h-9 shrink-0 items-center rounded-lg border border-[var(--status-danger)]/35 bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--status-danger)] hover:opacity-90"
          >
            Thử lại
          </button>
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] px-4 py-2.5 text-xs text-[var(--status-danger)]"
        >
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="shrink-0 font-semibold underline"
          >
            Đóng
          </button>
        </div>
      )}

      {items.length === 0 ? (
        initialError ? null : (
        <div className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-8 text-center space-y-3">
          <Camera className="mx-auto h-8 w-8 text-[var(--ink-muted)]" aria-hidden="true" />
          <h2 className="text-base font-bold">Chưa có ảnh nào từ các phòng công khai bạn tham gia</h2>
          <p className="text-sm text-[var(--ink-secondary)]">
            Trang này chỉ tổng hợp ảnh từ phòng công khai. Ảnh trong phòng riêng tư luôn được giữ riêng bên trong từng phòng.
          </p>
          <Link
            href="/"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[var(--accent-brick-solid)] px-5 text-sm font-semibold text-white hover:bg-[var(--accent-brick-solid-hover)]"
          >
            <span>Xem sảnh phòng chờ</span>
          </Link>
        </div>
        )
      ) : (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((item) => (
              <article
                key={item.photo.id}
                className="flex flex-col justify-between overflow-hidden rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)]"
              >
                <SignedPhotoImage
                  groupId={item.groupId}
                  photoId={item.photo.id}
                  initialUrl={item.photo.thumbnailUrl || item.photo.signedUrl}
                  fallbackUrl={item.photo.signedUrl}
                  alt={item.photo.caption || `Ảnh từ ${item.groupName}`}
                  openLabel={`Xem ảnh của ${item.photo.uploadedByName}`}
                  onOpen={() => setActivePhotoId(item.photo.id)}
                  className="h-52 w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                />

                <div className="flex flex-1 flex-col justify-between p-4 space-y-3">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
                      <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-[var(--ink-primary)]">
                        <UserAvatar
                          name={item.photo.uploadedByName}
                          avatarUrl={item.photo.uploadedByAvatarUrl}
                          size="sm"
                        />
                        <span className="truncate">{item.photo.uploadedByName}</span>
                      </span>
                      <span className="shrink-0 tabular-nums">
                        {formatVietnamTime(item.photo.createdAt)} ·{" "}
                        {formatVietnamDateLabel(item.createdDate)}
                      </span>
                    </div>

                    {item.photo.caption && (
                      <p className="break-words text-sm text-[var(--ink-primary)]">
                        {item.photo.caption}
                      </p>
                    )}

                    {item.photo.locationLabel && (
                      <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-[var(--status-finalized)]">
                        <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span className="break-words">{item.photo.locationLabel}</span>
                        {item.photo.googleMapsUrl && (
                          <a
                            href={item.photo.googleMapsUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-0.5 py-1 underline"
                          >
                            <span>Bản đồ</span>
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          </a>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t border-[var(--border-paper)] pt-2.5 text-xs">
                    <button
                      type="button"
                      disabled={Boolean(likingPhotoIds[item.photo.id])}
                      aria-label={item.photo.likedByMe ? "Bỏ thả tim ảnh" : "Thả tim ảnh"}
                      aria-pressed={item.photo.likedByMe}
                      onClick={() => void handleToggleLike(item.photo.id)}
                      className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border px-2.5 font-semibold transition-colors disabled:opacity-60 ${
                        item.photo.likedByMe
                          ? "border-[var(--status-like-border)] bg-[var(--status-like-soft)] text-[var(--status-like)]"
                          : "border-transparent text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                      }`}
                    >
                      <Heart
                        className={`h-3.5 w-3.5 ${item.photo.likedByMe ? "fill-current" : ""}`}
                        aria-hidden="true"
                      />
                      <span className="tabular-nums">{item.photo.likeCount}</span>
                    </button>
                    <Link
                      href={`/groups/${item.groupId}/today`}
                      className="inline-flex min-w-0 items-center gap-1 py-1.5 font-semibold text-[var(--accent-brick)] hover:underline"
                    >
                      <span className="max-w-[160px] truncate">{item.groupName}</span>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              </article>
            ))}
          </div>

          {loadingMore && <FeedGridSkeleton count={3} />}

          {loadMoreError && (
            <div className="text-center">
              <button
                type="button"
                onClick={() => void loadMore()}
                className="inline-flex min-h-10 items-center rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
              >
                {loadMoreError}
              </button>
            </div>
          )}

          {hasMore && !loadingMore && !loadMoreError && (
            <div ref={sentinelRef} className="flex justify-center pt-1">
              <button
                type="button"
                onClick={() => void loadMore()}
                className="inline-flex min-h-10 items-center rounded-xl border border-[var(--border-paper)] bg-[var(--bg-surface)] px-4 text-xs font-semibold text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                Xem thêm ảnh
              </button>
            </div>
          )}

          {!hasMore && (
            <p className="pt-1 text-center text-xs text-[var(--ink-muted)]">
              Đã hiển thị hết ảnh vui chơi hiện có.
            </p>
          )}
        </div>
      )}

      {activePhotoId !== null && (
        <PhotoLightbox
          photos={allPhotos}
          activeIndex={null}
          activePhotoId={activePhotoId}
          onClose={() => setActivePhotoId(null)}
          onChangeIndex={() => {}}
          onChangePhotoId={setActivePhotoId}
          onDelete={handleDeletePhoto}
          onToggleLike={handleToggleLike}
        />
      )}
    </>
  );
}

"use client";

import { AlertCircle, ExternalLink, Lock, MapPin, UserPlus, Vote } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { AuthModal } from "@/components/auth/AuthModal";
import { PhotoLightbox } from "@/components/photos/PhotoLightbox";
import { PhotoUploadSheet } from "@/components/photos/PhotoUploadSheet";
import { useGroupRealtime } from "@/components/shell/useGroupRealtime";
import {
  consumePendingAuthAction,
  type PendingAuthAction,
  savePendingAuthAction,
} from "@/lib/client/pending-auth-action";
import { trackEvent } from "@/lib/analytics/client";
import { buildGoogleMapsPlaceUrl } from "@/lib/domain/places-categories";
import type { LunchPhoto, RoomComment, TodayPollPayload } from "@/lib/domain/types";
import { RoomCommentsSection } from "./RoomCommentsSection";
import { RoomHeroCard } from "./RoomHeroCard";
import { RoomPhotoGallery } from "./RoomPhotoGallery";

interface RoomHubClientProps {
  groupId: string;
  initialData: TodayPollPayload;
}

export function RoomHubClient({ groupId, initialData }: RoomHubClientProps) {
  const router = useRouter();
  const [data, setData] = useState<TodayPollPayload>(initialData);
  const [photosNextCursor, setPhotosNextCursor] = useState<string | null>(
    initialData.photosNextCursor ?? null,
  );
  const [photosHasMore, setPhotosHasMore] = useState<boolean>(
    Boolean(initialData.photosHasMore),
  );
  const [totalPhotoCount, setTotalPhotoCount] = useState<number>(
    initialData.totalPhotoCount ?? initialData.photos.length,
  );
  const [loadingMorePhotos, setLoadingMorePhotos] = useState(false);
  const [photosLoadError, setPhotosLoadError] = useState<string | null>(null);

  const [commentsNextCursor, setCommentsNextCursor] = useState<string | null>(
    initialData.commentsNextCursor ?? null,
  );
  const [commentsHasMore, setCommentsHasMore] = useState<boolean>(
    Boolean(initialData.commentsHasMore),
  );
  const [totalCommentCount, setTotalCommentCount] = useState<number>(
    initialData.totalCommentCount ?? initialData.comments.length,
  );
  const [loadingOlderComments, setLoadingOlderComments] = useState(false);
  const [commentsLoadError, setCommentsLoadError] = useState<string | null>(null);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [joining, setJoining] = useState(false);
  const [commentText, setCommentText] = useState("");
  const [postingComment, setPostingComment] = useState(false);
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(null);
  const [likingPhotoIds, setLikingPhotoIds] = useState<Record<string, boolean>>({});
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const resumedRef = useRef(false);

  const refreshRoom = useCallback(async () => {
    try {
      const res = await fetch(`/api/groups/${groupId}/polls/today`, { cache: "no-store" });
      if (res.ok) {
        const next = (await res.json()) as TodayPollPayload;
        setData((prev) => {
          const freshPhotoIds = new Set(next.photos.map((p) => p.id));
          const oldestFreshPhotoAt =
            next.photos.length > 0 ? next.photos[next.photos.length - 1].createdAt : null;
          const preservedOlderPhotos = oldestFreshPhotoAt
            ? prev.photos.filter(
                (p) => !freshPhotoIds.has(p.id) && p.createdAt <= oldestFreshPhotoAt,
              )
            : [];

          const freshCommentIds = new Set(next.comments.map((c) => c.id));
          const oldestFreshCommentAt = next.comments[0]?.createdAt ?? null;
          const preservedOlderComments = oldestFreshCommentAt
            ? prev.comments.filter(
                (c) => !freshCommentIds.has(c.id) && c.createdAt <= oldestFreshCommentAt,
              )
            : [];

          return {
            ...next,
            photos: [...next.photos, ...preservedOlderPhotos],
            comments: [...preservedOlderComments, ...next.comments],
          };
        });
        if (next.totalPhotoCount !== undefined) setTotalPhotoCount(next.totalPhotoCount);
        if (next.totalCommentCount !== undefined) setTotalCommentCount(next.totalCommentCount);
      }
    } catch {
      // Sẽ đồng bộ lại khi mạng ổn định
    }
  }, [groupId]);

  useEffect(() => {
    setData(initialData);
    setPhotosNextCursor(initialData.photosNextCursor ?? null);
    setPhotosHasMore(Boolean(initialData.photosHasMore));
    setTotalPhotoCount(initialData.totalPhotoCount ?? initialData.photos.length);
    setCommentsNextCursor(initialData.commentsNextCursor ?? null);
    setCommentsHasMore(Boolean(initialData.commentsHasMore));
    setTotalCommentCount(initialData.totalCommentCount ?? initialData.comments.length);
  }, [initialData]);

  const loadMorePhotos = useCallback(async () => {
    if (!photosHasMore || !photosNextCursor || loadingMorePhotos) return;
    setLoadingMorePhotos(true);
    setPhotosLoadError(null);
    try {
      const res = await fetch(
        `/api/groups/${groupId}/photos?mode=flat&cursor=${encodeURIComponent(photosNextCursor)}&limit=12`,
        { cache: "no-store" },
      );
      if (!res.ok) {
        setPhotosLoadError("Không thể tải thêm ảnh. Bấm để thử lại.");
        return;
      }
      const json = (await res.json()) as {
        items?: LunchPhoto[];
        nextCursor?: string | null;
        hasMore?: boolean;
      };
      const incoming = json.items ?? [];
      setData((prev) => {
        const seen = new Set(prev.photos.map((p) => p.id));
        const merged = [...prev.photos];
        for (const p of incoming) {
          if (!seen.has(p.id)) {
            seen.add(p.id);
            merged.push(p);
          }
        }
        return { ...prev, photos: merged };
      });
      setPhotosNextCursor(json.nextCursor ?? null);
      setPhotosHasMore(Boolean(json.hasMore));
    } catch {
      setPhotosLoadError("Mất kết nối khi tải thêm ảnh.");
    } finally {
      setLoadingMorePhotos(false);
    }
  }, [groupId, photosHasMore, photosNextCursor, loadingMorePhotos]);

  const loadOlderComments = useCallback(async () => {
    if (!commentsHasMore || !commentsNextCursor || loadingOlderComments) return;
    setLoadingOlderComments(true);
    setCommentsLoadError(null);
    try {
      const res = await fetch(
        `/api/groups/${groupId}/comments?before=${encodeURIComponent(commentsNextCursor)}&limit=20`,
        { cache: "no-store" },
      );
      if (!res.ok) {
        setCommentsLoadError("Không thể tải thêm bình luận.");
        return;
      }
      const json = (await res.json()) as {
        items?: RoomComment[];
        nextCursor?: string | null;
        hasMore?: boolean;
      };
      const incoming = json.items ?? [];
      setData((prev) => {
        const seen = new Set(prev.comments.map((c) => c.id));
        const olderUnique = incoming.filter((c) => !seen.has(c.id));
        return { ...prev, comments: [...olderUnique, ...prev.comments] };
      });
      setCommentsNextCursor(json.nextCursor ?? null);
      setCommentsHasMore(Boolean(json.hasMore));
    } catch {
      setCommentsLoadError("Mất kết nối khi tải bình luận cũ.");
    } finally {
      setLoadingOlderComments(false);
    }
  }, [groupId, commentsHasMore, commentsNextCursor, loadingOlderComments]);

  useGroupRealtime(groupId, refreshRoom, data.isMember);

  const activePollId = data.pollDetail?.poll.id ?? null;

  const googleMapsUrl =
    data.isMember && (data.group.meetingLat != null || data.group.meetingLabel)
      ? buildGoogleMapsPlaceUrl({
          name: data.group.meetingLabel || data.group.name,
          lat: data.group.meetingLat,
          lng: data.group.meetingLng,
        })
      : null;

  const joinRoomDirectly = useCallback(async (): Promise<boolean> => {
    setJoining(true);
    setErrorMessage(null);
    try {
      const res = await fetch(`/api/groups/${groupId}/join`, { method: "POST" });
      if (res.status === 401) {
        setAuthModalOpen(true);
        return false;
      }
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMessage(json.error?.message || "Không thể tham gia phòng.");
        return false;
      }
      await refreshRoom();
      trackEvent("room_joined", { via: "room_hub" });
      router.refresh();
      return true;
    } catch {
      setErrorMessage("Mất kết nối khi tham gia phòng.");
      return false;
    } finally {
      setJoining(false);
    }
  }, [groupId, refreshRoom, router]);

  useEffect(() => {
    if (!data.isAuthenticated || data.isMember || data.isExpired || resumedRef.current) return;
    const pending = consumePendingAuthAction(
      (a): a is Extract<PendingAuthAction, { type: "join_room" }> =>
        a.type === "join_room" && a.source === "room" && a.groupId === groupId,
    );
    if (!pending) return;
    resumedRef.current = true;
    void joinRoomDirectly();
  }, [data.isAuthenticated, data.isMember, data.isExpired, groupId, joinRoomDirectly]);

  function handleJoinClick() {
    if (!data.isAuthenticated) {
      setAuthModalOpen(true);
      return;
    }
    void joinRoomDirectly();
  }

  async function handleToggleLike(photoId: string) {
    if (!data.isMember || data.isExpired || likingPhotoIds[photoId]) return;
    setErrorMessage(null);
    setLikingPhotoIds((prev) => ({ ...prev, [photoId]: true }));

    // Cập nhật lạc quan giao diện ngay lập tức
    setData((prev) => ({
      ...prev,
      photos: prev.photos.map((ph) =>
        ph.id === photoId
          ? {
              ...ph,
              likedByMe: !ph.likedByMe,
              likeCount: Math.max(0, ph.likeCount + (ph.likedByMe ? -1 : 1)),
            }
          : ph,
      ),
    }));

    try {
      const res = await fetch(`/api/groups/${groupId}/photos/${photoId}/like`, {
        method: "POST",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMessage(json.error?.message || "Không thể thả tim lúc này.");
        await refreshRoom();
        return;
      }
      const liked = Boolean(json.liked);
      trackEvent("photo_liked", { liked });
      setData((prev) => ({
        ...prev,
        photos: prev.photos.map((ph) =>
          ph.id === photoId
            ? { ...ph, likedByMe: liked, likeCount: Number(json.likeCount ?? 0) }
            : ph,
        ),
      }));
    } catch {
      setErrorMessage("Mất kết nối khi thả tim.");
      await refreshRoom();
    } finally {
      setLikingPhotoIds((prev) => ({ ...prev, [photoId]: false }));
    }
  }

  async function handleDeletePhoto(photoId: string) {
    setErrorMessage(null);
    const res = await fetch(`/api/groups/${groupId}/photos/${photoId}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      setErrorMessage(json.error?.message || "Không thể xóa ảnh.");
      return;
    }
    setData((prev) => ({
      ...prev,
      photos: prev.photos.filter((p) => p.id !== photoId),
    }));
    setTotalPhotoCount((c) => Math.max(0, c - 1));
  }

  async function handleSubmitComment(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = commentText.trim();
    if (!trimmed || !data.isMember || data.isExpired || postingComment) return;

    setPostingComment(true);
    setErrorMessage(null);
    try {
      const res = await fetch(`/api/groups/${groupId}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: trimmed }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMessage(json.error?.message || "Không thể gửi bình luận.");
        return;
      }
      const created = json.comment as RoomComment;
      trackEvent("comment_posted");
      setCommentText("");
      let added = false;
      setData((prev) => {
        if (prev.comments.some((c) => c.id === created.id)) return prev;
        added = true;
        return {
          ...prev,
          comments: [...prev.comments, created],
        };
      });
      if (added) setTotalCommentCount((c) => c + 1);
    } catch {
      setErrorMessage("Mất kết nối khi gửi bình luận.");
    } finally {
      setPostingComment(false);
    }
  }

  async function handleDeleteComment(commentId: string) {
    if (deletingCommentId) return;
    setDeletingCommentId(commentId);
    setErrorMessage(null);
    try {
      const res = await fetch(`/api/groups/${groupId}/comments/${commentId}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setErrorMessage(json.error?.message || "Không thể xóa bình luận.");
        return;
      }
      setData((prev) => ({
        ...prev,
        comments: prev.comments.filter((c) => c.id !== commentId),
      }));
      setTotalCommentCount((c) => Math.max(0, c - 1));
    } finally {
      setDeletingCommentId(null);
    }
  }

  function handleUploadedPhoto(photo: LunchPhoto) {
    let added = false;
    setData((prev) => {
      if (!prev.photos.some((p) => p.id === photo.id)) added = true;
      return {
        ...prev,
        photos: [photo, ...prev.photos.filter((p) => p.id !== photo.id)],
      };
    });
    if (added) setTotalPhotoCount((c) => c + 1);
  }

  return (
    <div className="space-y-5">
      <RoomHeroCard data={data} />

      {errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] px-4 py-3 text-sm text-[var(--status-danger)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Way B: Khóa địa điểm, ảnh chi tiết & bình luận nếu chưa tham gia */}
      {!data.isMember ? (
        <section className="rounded-2xl border border-[var(--accent-brick)]/30 bg-[var(--bg-surface)] p-6 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--accent-brick-soft)] text-[var(--accent-brick)]">
            <Lock className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="mx-auto max-w-md space-y-1.5">
            <h2 className="text-lg font-bold text-[var(--ink-primary)]">
              Tham gia phòng để xem địa điểm, ảnh &amp; bình luận
            </h2>
            <p className="text-sm leading-relaxed text-[var(--ink-secondary)]">
              Khách bên ngoài chỉ xem trước ảnh bìa và thông tin chung. Bấm Tham gia để mở vị trí
              Google Maps, xem toàn bộ ảnh check-in, đăng ảnh mới và thả tim trò chuyện cùng nhóm.
            </p>
          </div>
          {data.isExpired ? (
            <div className="inline-flex items-center gap-2 rounded-xl bg-[var(--bg-subtle)] px-4 py-2.5 text-sm font-semibold text-[var(--ink-muted)]">
              Phòng này đã hết hạn 24 giờ nên không thể tham gia thêm.
            </div>
          ) : (
            <button
              type="button"
              disabled={joining}
              onClick={handleJoinClick}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[var(--accent-brick)] px-6 text-sm font-semibold text-white hover:bg-[var(--accent-brick-hover)] disabled:opacity-60"
            >
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              <span>{joining ? "Đang tham gia..." : "Tham gia phòng ngay"}</span>
            </button>
          )}
        </section>
      ) : (
        <>
          {/* Thẻ địa điểm chính của phòng */}
          <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--status-finalized)]">
                  <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Địa điểm buổi hẹn</span>
                </div>
                <p className="text-base font-bold text-[var(--ink-primary)]">
                  {data.group.meetingLabel || "Chủ phòng chưa đặt tên địa điểm cụ thể"}
                </p>
                {data.group.meetingLat != null && data.group.meetingLng != null && (
                  <p className="text-xs text-[var(--ink-muted)] tabular-nums">
                    Tọa độ GPS: {data.group.meetingLat.toFixed(5)},{" "}
                    {data.group.meetingLng.toFixed(5)}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {googleMapsUrl && (
                  <a
                    href={googleMapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--status-finalized)] px-4 text-xs font-semibold text-white hover:opacity-95"
                  >
                    <span>Mở Google Maps</span>
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                )}
                <Link
                  href={`/groups/${groupId}/vote`}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3.5 text-xs font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
                >
                  <Vote className="h-3.5 w-3.5 text-[var(--accent-brick)]" aria-hidden="true" />
                  <span>Tab bình chọn quán</span>
                </Link>
              </div>
            </div>
          </section>

          <RoomPhotoGallery
            groupId={groupId}
            photos={data.photos}
            totalCount={totalPhotoCount}
            hasMore={photosHasMore}
            loadingMore={loadingMorePhotos}
            loadMoreError={photosLoadError}
            isExpired={data.isExpired}
            canUpload={Boolean(!data.isExpired && activePollId)}
            likingPhotoIds={likingPhotoIds}
            onOpenUpload={() => setUploadOpen(true)}
            onSelectPhotoIndex={setLightboxIndex}
            onToggleLike={(photoId) => void handleToggleLike(photoId)}
            onLoadMore={() => void loadMorePhotos()}
          />

          <RoomCommentsSection
            comments={data.comments}
            totalCount={totalCommentCount}
            hasMoreOlder={commentsHasMore}
            loadingOlder={loadingOlderComments}
            loadOlderError={commentsLoadError}
            isExpired={data.isExpired}
            commentText={commentText}
            postingComment={postingComment}
            deletingCommentId={deletingCommentId}
            onCommentTextChange={setCommentText}
            onSubmitComment={handleSubmitComment}
            onDeleteComment={(commentId) => void handleDeleteComment(commentId)}
            onLoadOlder={() => void loadOlderComments()}
          />
        </>
      )}

      {activePollId && (
        <PhotoUploadSheet
          open={uploadOpen}
          groupId={groupId}
          pollId={activePollId}
          placeName={data.group.name}
          defaultLocationLabel={data.group.meetingLabel}
          defaultLat={data.group.meetingLat}
          defaultLng={data.group.meetingLng}
          onClose={() => setUploadOpen(false)}
          onUploaded={handleUploadedPhoto}
        />
      )}

      <PhotoLightbox
        photos={data.photos}
        activeIndex={lightboxIndex}
        onClose={() => setLightboxIndex(null)}
        onChangeIndex={setLightboxIndex}
        onDelete={handleDeletePhoto}
        onToggleLike={handleToggleLike}
      />

      <AuthModal
        open={authModalOpen}
        title="Đăng nhập để tham gia phòng"
        onClose={() => setAuthModalOpen(false)}
        onBeforeOAuth={() => {
          savePendingAuthAction({ type: "join_room", groupId, source: "room" });
        }}
        onSuccess={async () => {
          await joinRoomDirectly();
        }}
      />
    </div>
  );
}


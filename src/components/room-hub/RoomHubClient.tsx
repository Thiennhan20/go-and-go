"use client";

import { AlertCircle, Bell, Lock, UserPlus, X } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useGroupRealtime } from "@/components/shell/useGroupRealtime";

const AuthModal = dynamic(
  () => import("@/components/auth/AuthModal").then((m) => m.AuthModal),
  { ssr: false },
);
const PhotoLightbox = dynamic(
  () => import("@/components/photos/PhotoLightbox").then((m) => m.PhotoLightbox),
  { ssr: false },
);
const PhotoUploadSheet = dynamic(
  () => import("@/components/photos/PhotoUploadSheet").then((m) => m.PhotoUploadSheet),
  { ssr: false },
);
const ManualPlaceModal = dynamic(
  () => import("@/components/places/ManualPlaceModal").then((m) => m.ManualPlaceModal),
  { ssr: false },
);
import { trackEvent } from "@/lib/analytics/client";
import { mergeUniqueById, prependUniqueById } from "@/lib/client/pagination";
import {
  consumePendingAuthAction,
  type PendingAuthAction,
  savePendingAuthAction,
} from "@/lib/client/pending-auth-action";
import { buildGoogleMapsPlaceUrl } from "@/lib/domain/places-categories";
import type {
  LunchPhoto,
  PlaceCategory,
  PollDetail,
  RoomComment,
  TodayPollPayload,
} from "@/lib/domain/types";
import { RoomCommentsSection } from "./RoomCommentsSection";
import { RoomHeroCard } from "./RoomHeroCard";
import { RoomPhotoGallery } from "./RoomPhotoGallery";
import { RoomPollSection } from "./RoomPollSection";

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
  const [nominateOpen, setNominateOpen] = useState(false);
  const [busyPollAction, setBusyPollAction] = useState<string | null>(null);
  const [pendingVoteIds, setPendingVoteIds] = useState<Record<string, boolean>>({});
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [joining, setJoining] = useState(false);
  const [commentText, setCommentText] = useState("");
  const [postingComment, setPostingComment] = useState(false);
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(null);
  const [likingPhotoIds, setLikingPhotoIds] = useState<Record<string, boolean>>({});
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [roomDeleted, setRoomDeleted] = useState(false);
  const [liveNotice, setLiveNotice] = useState<{
    id: number;
    text: string;
    targetId: "room-poll" | "room-photos" | "room-comments";
  } | null>(null);
  const resumedRef = useRef(false);
  const viewerIdRef = useRef<string | null>(initialData.viewerId ?? null);
  const busyPollActionRef = useRef<string | null>(null);
  const photosHasMoreRef = useRef<boolean>(Boolean(initialData.photosHasMore));
  const commentsHasMoreRef = useRef<boolean>(Boolean(initialData.commentsHasMore));

  useEffect(() => {
    viewerIdRef.current = data.viewerId ?? null;
  }, [data.viewerId]);

  useEffect(() => {
    busyPollActionRef.current = busyPollAction;
  }, [busyPollAction]);

  useEffect(() => {
    photosHasMoreRef.current = photosHasMore;
  }, [photosHasMore]);

  useEffect(() => {
    commentsHasMoreRef.current = commentsHasMore;
  }, [commentsHasMore]);

  useEffect(() => {
    if (!liveNotice) return;
    const timer = setTimeout(() => setLiveNotice(null), 7_000);
    return () => clearTimeout(timer);
  }, [liveNotice]);

  const showLiveNotice = useCallback(
    (text: string, targetId: "room-poll" | "room-photos" | "room-comments") => {
      setLiveNotice({ id: Date.now(), text, targetId });
    },
    [],
  );

  const refreshRoom = useCallback(async () => {
    try {
      const res = await fetch(`/api/groups/${groupId}/polls/today`, { cache: "no-store" });
      if (res.status === 404) {
        setRoomDeleted(true);
        return;
      }
      if (res.ok) {
        const next = (await res.json()) as TodayPollPayload;
        let finalizedByOwner = false;
        setData((prev) => {
          if (
            prev.pollDetail?.poll.status === "open" &&
            next.pollDetail?.poll.status === "finalized" &&
            !busyPollActionRef.current &&
            !prev.isOwner
          ) {
            finalizedByOwner = true;
          }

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
        if (finalizedByOwner) {
          showLiveNotice("Chủ phòng vừa chốt địa điểm!", "room-poll");
        }
      }
    } catch {
      // Sẽ đồng bộ lại khi mạng ổn định
    }
  }, [groupId, showLiveNotice]);

  const refreshPhotosOnly = useCallback(async () => {
    try {
      const res = await fetch(`/api/groups/${groupId}/photos?mode=flat&limit=12`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const json = (await res.json()) as { items?: LunchPhoto[]; hasMore?: boolean };
      const incoming = json.items ?? [];
      let hasNewFromOther = false;
      let nextTotal: number | null = null;

      setData((prev) => {
        const prevIds = new Set(prev.photos.map((p) => p.id));
        const freshIds = new Set(incoming.map((p) => p.id));
        const oldestFreshPhotoAt =
          incoming.length > 0 ? incoming[incoming.length - 1].createdAt : null;

        hasNewFromOther = incoming.some(
          (p) => !prevIds.has(p.id) && p.uploadedBy !== viewerIdRef.current,
        );

        const preservedOlder = oldestFreshPhotoAt
          ? prev.photos.filter(
              (p) => !freshIds.has(p.id) && p.createdAt <= oldestFreshPhotoAt,
            )
          : [];
        const merged = [...incoming, ...preservedOlder];
        const prevFreshWindowCount = oldestFreshPhotoAt
          ? prev.photos.filter((p) => p.createdAt > oldestFreshPhotoAt || freshIds.has(p.id))
              .length
          : prev.photos.length;
        const delta = incoming.length - prevFreshWindowCount;

        setTotalPhotoCount((prevTotal) => {
          const computed = !photosHasMoreRef.current
            ? merged.length
            : Math.max(merged.length, prevTotal + delta);
          nextTotal = computed;
          return computed;
        });

        return { ...prev, photos: merged };
      });

      if (hasNewFromOther && nextTotal !== 0) {
        showLiveNotice("Có ảnh check-in mới ↓", "room-photos");
      }
    } catch {
      // Sẽ đồng bộ lại khi mạng ổn định
    }
  }, [groupId, showLiveNotice]);

  const refreshCommentsOnly = useCallback(async () => {
    try {
      const res = await fetch(`/api/groups/${groupId}/comments?limit=20`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const json = (await res.json()) as { items?: RoomComment[]; hasMore?: boolean };
      const incoming = json.items ?? [];
      let hasNewFromOther = false;

      setData((prev) => {
        const prevIds = new Set(prev.comments.map((c) => c.id));
        const freshIds = new Set(incoming.map((c) => c.id));
        const oldestFreshCommentAt = incoming[0]?.createdAt ?? null;

        hasNewFromOther = incoming.some(
          (c) => !prevIds.has(c.id) && c.userId !== viewerIdRef.current,
        );

        const preservedOlder = oldestFreshCommentAt
          ? prev.comments.filter(
              (c) => !freshIds.has(c.id) && c.createdAt <= oldestFreshCommentAt,
            )
          : [];
        const merged = [...preservedOlder, ...incoming];
        const prevFreshWindowCount = oldestFreshCommentAt
          ? prev.comments.filter(
              (c) => c.createdAt > oldestFreshCommentAt || freshIds.has(c.id),
            ).length
          : prev.comments.length;
        const delta = incoming.length - prevFreshWindowCount;

        setTotalCommentCount((prevTotal) =>
          !commentsHasMoreRef.current
            ? merged.length
            : Math.max(merged.length, prevTotal + delta),
        );

        return { ...prev, comments: merged };
      });

      if (hasNewFromOther) {
        showLiveNotice("Có bình luận mới ↓", "room-comments");
      }
    } catch {
      // Sẽ đồng bộ lại khi mạng ổn định
    }
  }, [groupId, showLiveNotice]);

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
      setData((prev) => ({
        ...prev,
        photos: mergeUniqueById(prev.photos, incoming, (p) => p.id),
      }));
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
      setData((prev) => ({
        ...prev,
        comments: prependUniqueById(incoming, prev.comments, (c) => c.id),
      }));
      setCommentsNextCursor(json.nextCursor ?? null);
      setCommentsHasMore(Boolean(json.hasMore));
    } catch {
      setCommentsLoadError("Mất kết nối khi tải bình luận cũ.");
    } finally {
      setLoadingOlderComments(false);
    }
  }, [groupId, commentsHasMore, commentsNextCursor, loadingOlderComments]);

  const { onlineCount } = useGroupRealtime(
    groupId,
    {
      onPollOrMembersChange: refreshRoom,
      onPhotosChange: refreshPhotosOnly,
      onCommentsChange: refreshCommentsOnly,
    },
    data.isMember && !roomDeleted,
    data.viewerId ?? null,
  );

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
      const msg = json.error?.message || "Không thể xóa ảnh.";
      setErrorMessage(msg);
      throw new Error(msg);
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

  async function handleNominatePlace(input: {
    manualName: string;
    manualAddress: string;
    category: PlaceCategory;
    lat: number | null;
    lng: number | null;
  }) {
    if (!activePollId) {
      throw new Error("Phòng chưa mở bình chọn.");
    }
    const res = await fetch(`/api/groups/${groupId}/polls/${activePollId}/nominations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: "manual",
        manualName: input.manualName,
        manualAddress: input.manualAddress || null,
        category: input.category,
        lat: input.lat,
        lng: input.lng,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(json.error?.message || "Không thể đề xuất địa điểm.");
    }
    const updatedPoll = json.pollDetail as PollDetail | undefined;
    if (updatedPoll) {
      setData((prev) => ({ ...prev, pollDetail: updatedPoll }));
    }
    trackEvent("place_nominated", { source: "manual" });
  }

  async function handleToggleVote(nominationId: string, currentlyVoted: boolean) {
    if (!activePollId || pendingVoteIds[nominationId] || data.isExpired) return;
    setPendingVoteIds((prev) => ({ ...prev, [nominationId]: true }));
    setErrorMessage(null);
    try {
      const res = await fetch(`/api/groups/${groupId}/polls/${activePollId}/votes`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nominationId,
          selected: !currentlyVoted,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMessage(json.error?.message || "Không thể cập nhật bình chọn.");
        return;
      }
      const updatedPoll = json.pollDetail as PollDetail | undefined;
      if (updatedPoll) {
        setData((prev) => ({ ...prev, pollDetail: updatedPoll }));
      }
      trackEvent("vote_toggled", { selected: !currentlyVoted });
    } catch {
      setErrorMessage("Mất kết nối khi bình chọn. Vui lòng thử lại.");
    } finally {
      setPendingVoteIds((prev) => ({ ...prev, [nominationId]: false }));
    }
  }

  async function handleFinalizePoll(manualNominationId?: string) {
    if (!activePollId || !data.isOwner || data.isExpired) return;
    setBusyPollAction("finalize");
    setErrorMessage(null);
    try {
      const res = await fetch(`/api/groups/${groupId}/polls/${activePollId}/finalize`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ manualNominationId: manualNominationId ?? null }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMessage(json.error?.message || "Không thể chốt địa điểm.");
        return;
      }
      const updatedPoll = json.pollDetail as PollDetail | undefined;
      if (updatedPoll) {
        setData((prev) => ({ ...prev, pollDetail: updatedPoll }));
      }
      trackEvent("poll_finalized", {
        mode: manualNominationId ? "manual_no_votes" : "top_voted",
      });
      await refreshRoom();
    } catch {
      setErrorMessage("Mất kết nối khi chốt địa điểm.");
    } finally {
      setBusyPollAction(null);
    }
  }

  if (roomDeleted) {
    return (
      <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-8 text-center space-y-4">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--status-danger-soft)] text-[var(--status-danger)]">
          <AlertCircle className="h-6 w-6" aria-hidden="true" />
        </div>
        <div className="mx-auto max-w-md space-y-1.5">
          <h2 className="text-lg font-bold text-[var(--ink-primary)]">
            Phòng này đã bị xóa hoặc không còn tồn tại
          </h2>
          <p className="text-sm text-[var(--ink-secondary)]">
            Chủ phòng vừa giải tán phòng này hoặc đường dẫn không còn hiệu lực.
          </p>
        </div>
        <div>
          <Link
            href="/"
            className="inline-flex min-h-11 items-center justify-center rounded-xl bg-[var(--accent-brick-solid)] px-5 text-sm font-semibold text-white hover:bg-[var(--accent-brick-solid-hover)]"
          >
            Quay về sảnh phòng chờ
          </Link>
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-5">
      <RoomHeroCard data={data} totalPhotoCount={totalPhotoCount} onlineCount={onlineCount} />

      {errorMessage && (
        <div
          role="alert"
          className="fixed bottom-20 left-4 right-4 z-40 mx-auto flex max-w-md items-start justify-between gap-2.5 rounded-xl border border-[var(--status-danger)]/35 bg-[var(--status-danger-soft)] px-4 py-3 text-sm text-[var(--status-danger)] shadow-lg md:bottom-6"
        >
          <div className="flex min-w-0 items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="break-words">{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            aria-label="Đóng thông báo lỗi"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg hover:bg-black/10"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {liveNotice && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1 rounded-full border border-[var(--border-paper)] bg-[var(--bg-surface)] py-1.5 pl-3.5 pr-1.5 text-xs font-semibold text-[var(--ink-primary)] shadow-lg md:bottom-6"
        >
          <button
            type="button"
            onClick={() => {
              const target = document.getElementById(liveNotice.targetId);
              target?.scrollIntoView({ behavior: "smooth", block: "start" });
              setLiveNotice(null);
            }}
            className="inline-flex items-center gap-1.5 whitespace-nowrap py-0.5 hover:text-[var(--accent-brick)]"
          >
            <Bell className="h-3.5 w-3.5 text-[var(--accent-brick)]" aria-hidden="true" />
            <span>{liveNotice.text}</span>
          </button>
          <button
            type="button"
            onClick={() => setLiveNotice(null)}
            aria-label="Đóng thông báo cập nhật"
            className="flex h-6 w-6 items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--bg-paper)] hover:text-[var(--ink-primary)]"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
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
              Tham gia phòng để xem địa điểm, bình chọn, ảnh &amp; bình luận
            </h2>
            <p className="text-sm leading-relaxed text-[var(--ink-secondary)]">
              Khách bên ngoài chỉ xem trước ảnh bìa và thông tin chung. Bấm Tham gia để mở vị trí
              Google Maps, bình chọn điểm hẹn, xem ảnh check-in và trò chuyện cùng nhóm.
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
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[var(--accent-brick-solid)] px-6 text-sm font-semibold text-white hover:bg-[var(--accent-brick-solid-hover)] disabled:opacity-60"
            >
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              <span>{joining ? "Đang tham gia..." : "Tham gia phòng ngay"}</span>
            </button>
          )}
        </section>
      ) : (
        <>
          <RoomPollSection
            group={data.group}
            pollDetail={data.pollDetail}
            isOwner={data.isOwner}
            isExpired={data.isExpired}
            googleMapsUrl={googleMapsUrl}
            busyAction={busyPollAction}
            pendingVoteIds={pendingVoteIds}
            onOpenNominate={() => setNominateOpen(true)}
            onToggleVote={(nomId, voted) => void handleToggleVote(nomId, voted)}
            onFinalize={(manualId) => void handleFinalizePoll(manualId)}
          />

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

      {activePollId && uploadOpen && (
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

      {activePollId && nominateOpen && (
        <ManualPlaceModal
          open={nominateOpen}
          onClose={() => setNominateOpen(false)}
          onSubmit={handleNominatePlace}
        />
      )}

      {lightboxIndex !== null && (
        <PhotoLightbox
          photos={data.photos}
          activeIndex={lightboxIndex}
          onClose={() => setLightboxIndex(null)}
          onChangeIndex={setLightboxIndex}
          onDelete={handleDeletePhoto}
          onToggleLike={handleToggleLike}
        />
      )}

      {authModalOpen && (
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
      )}
    </div>
  );
}


"use client";

import { AlertCircle, Bell, ExternalLink, Lock, MapPin, UserPlus, X } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useGroupRealtime } from "@/components/shell/useGroupRealtime";
import { QrCodeModal } from "@/components/ui/QrCodeModal";
import { trackEvent } from "@/lib/analytics/client";
import { mergeUniqueById, prependUniqueById } from "@/lib/client/pagination";
import {
  consumePendingAuthAction,
  type PendingAuthAction,
  savePendingAuthAction,
} from "@/lib/client/pending-auth-action";
import { buildGoogleMapsPlaceUrl } from "@/lib/domain/places-categories";
import type { LunchPhoto, RoomComment, RoomHubPayload } from "@/lib/domain/types";
import { RoomCommentsSection } from "./RoomCommentsSection";
import { RoomHeroCard } from "./RoomHeroCard";
import { RoomPhotoGallery } from "./RoomPhotoGallery";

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

interface RoomHubClientProps {
  groupId: string;
  initialData: RoomHubPayload;
}

export function RoomHubClient({ groupId, initialData }: RoomHubClientProps) {
  const router = useRouter();
  const [data, setData] = useState<RoomHubPayload>(initialData);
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
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteCopied, setInviteCopied] = useState(false);
  const [qrInviteUrl, setQrInviteUrl] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [roomDeleted, setRoomDeleted] = useState(false);
  const [liveNotice, setLiveNotice] = useState<{
    id: number;
    text: string;
    targetId: "room-photos" | "room-comments";
  } | null>(null);

  const resumedRef = useRef(false);
  const viewerIdRef = useRef<string | null>(initialData.viewerId ?? null);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const photosHasMoreRef = useRef<boolean>(Boolean(initialData.photosHasMore));
  const commentsHasMoreRef = useRef<boolean>(Boolean(initialData.commentsHasMore));

  useEffect(() => {
    viewerIdRef.current = data.viewerId ?? null;
  }, [data.viewerId]);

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

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    };
  }, []);

  const showLiveNotice = useCallback(
    (text: string, targetId: "room-photos" | "room-comments") => {
      setLiveNotice({ id: Date.now(), text, targetId });
    },
    [],
  );

  const refreshRoom = useCallback(async () => {
    try {
      const res = await fetch(`/api/groups/${groupId}/hub`, { cache: "no-store" });
      if (res.status === 404) {
        setRoomDeleted(true);
        return;
      }
      if (res.ok) {
        const next = (await res.json()) as RoomHubPayload;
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

  const refreshPhotosOnly = useCallback(async () => {
    try {
      const res = await fetch(`/api/groups/${groupId}/photos?mode=flat&limit=12`, {
        cache: "no-store",
      });
      if (res.status === 404) {
        setRoomDeleted(true);
        return;
      }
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
      if (res.status === 404) {
        setRoomDeleted(true);
        return;
      }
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
      onMembersChange: refreshRoom,
      onPhotosChange: refreshPhotosOnly,
      onCommentsChange: refreshCommentsOnly,
    },
    data.isMember && !roomDeleted,
    data.viewerId ?? null,
  );

  const googleMapsUrl =
    data.isMember && (data.group.meetingLat != null || data.group.meetingLabel)
      ? buildGoogleMapsPlaceUrl({
          name: data.group.meetingLabel || data.group.name,
          lat: data.group.meetingLat,
          lng: data.group.meetingLng,
        })
      : null;

  const ensureInviteUrl = useCallback(async (): Promise<string | null> => {
    if (typeof window === "undefined" || !data.isOwner) return null;
    if (data.activeInviteToken) {
      return `${window.location.origin}/invite/${data.activeInviteToken}`;
    }

    setInviteBusy(true);
    setErrorMessage(null);
    try {
      const res = await fetch(`/api/groups/${groupId}/invites`, { method: "POST" });
      const json = (await res.json().catch(() => ({}))) as {
        invite?: { token?: string };
        error?: { message?: string };
      };
      if (!res.ok || !json.invite?.token) {
        setErrorMessage(json.error?.message || "Không thể tạo link mời vào phòng.");
        return null;
      }
      const token = json.invite.token;
      setData((prev) => ({ ...prev, activeInviteToken: token }));
      return `${window.location.origin}/invite/${token}`;
    } catch {
      setErrorMessage("Mất kết nối khi tạo link mời.");
      return null;
    } finally {
      setInviteBusy(false);
    }
  }, [data.activeInviteToken, data.isOwner, groupId]);

  const handleShareInvite = useCallback(async () => {
    const inviteUrl = await ensureInviteUrl();
    if (!inviteUrl) return;

    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: `Mời tham gia phòng ${data.group.name}`,
          text: `Tham gia phòng "${data.group.name}" trên Đi Đâu Đây để xem ảnh và trò chuyện nhé:`,
          url: inviteUrl,
        });
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
      }
    }

    try {
      await navigator.clipboard.writeText(inviteUrl);
      setInviteCopied(true);
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = setTimeout(() => setInviteCopied(false), 2200);
    } catch {
      setQrInviteUrl(inviteUrl);
    }
  }, [data.group.name, ensureInviteUrl]);

  const handleOpenQr = useCallback(async () => {
    const inviteUrl = await ensureInviteUrl();
    if (inviteUrl) {
      setQrInviteUrl(inviteUrl);
    }
  }, [ensureInviteUrl]);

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
    if (!data.isMember || likingPhotoIds[photoId]) return;
    setErrorMessage(null);
    setLikingPhotoIds((prev) => ({ ...prev, [photoId]: true }));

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
        await refreshPhotosOnly();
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
      await refreshPhotosOnly();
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
    if (!trimmed || !data.isMember || postingComment) return;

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
      <RoomHeroCard
        data={data}
        totalPhotoCount={totalPhotoCount}
        onlineCount={onlineCount}
        inviteCopied={inviteCopied}
        inviteBusy={inviteBusy}
        onShareInvite={data.isOwner ? () => void handleShareInvite() : undefined}
        onOpenQr={data.isOwner ? () => void handleOpenQr() : undefined}
      />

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
              Google Maps, đăng ảnh check-in và trò chuyện cùng nhóm.
            </p>
          </div>
          {data.isExpired ? (
            <div className="inline-flex items-center gap-2 rounded-xl bg-[var(--bg-subtle)] px-4 py-2.5 text-sm font-semibold text-[var(--ink-muted)]">
              Phòng này đã đóng trên sảnh công khai. Bạn cần link mời từ chủ phòng để vào.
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
          {(data.group.meetingLabel || googleMapsUrl) && (
            <section className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] px-4 py-3 text-sm">
              <div className="flex min-w-0 items-center gap-2">
                <MapPin
                  className="h-4 w-4 shrink-0 text-[var(--status-finalized)]"
                  aria-hidden="true"
                />
                <span className="truncate font-medium text-[var(--ink-primary)]">
                  {data.group.meetingLabel || "Vị trí phòng"}
                </span>
              </div>
              {googleMapsUrl && (
                <a
                  href={googleMapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-xl bg-[var(--status-finalized-soft)] px-3 text-xs font-semibold text-[var(--status-finalized)] hover:opacity-90"
                >
                  <span>Mở Google Maps</span>
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              )}
            </section>
          )}

          <RoomPhotoGallery
            groupId={groupId}
            photos={data.photos}
            totalCount={totalPhotoCount}
            hasMore={photosHasMore}
            loadingMore={loadingMorePhotos}
            loadMoreError={photosLoadError}
            canUpload={data.isMember}
            canLike={data.isMember}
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

      {data.isMember && uploadOpen && (
        <PhotoUploadSheet
          open={uploadOpen}
          groupId={groupId}
          roomName={data.group.name}
          defaultLocationLabel={data.group.meetingLabel}
          defaultLat={data.group.meetingLat}
          defaultLng={data.group.meetingLng}
          onClose={() => setUploadOpen(false)}
          onUploaded={handleUploadedPhoto}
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

      {qrInviteUrl && (
        <QrCodeModal
          open={Boolean(qrInviteUrl)}
          onClose={() => setQrInviteUrl(null)}
          url={qrInviteUrl}
          roomName={data.group.name}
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

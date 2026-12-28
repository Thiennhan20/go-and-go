"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { useGroupRealtime } from "@/components/shell/useGroupRealtime";
import { trackEvent } from "@/lib/analytics/client";
import {
  consumePendingAuthAction,
  type PendingAuthAction,
} from "@/lib/client/pending-auth-action";
import {
  applyBroadcastEvent,
  createInitialRoomHubState,
  roomHubReducer,
} from "@/lib/client/room-hub-state";
import type { LunchPhoto, RoomComment, RoomHubPayload } from "@/lib/domain/types";
import type { RoomSyncBroadcastEvent } from "@/lib/supabase/realtime-broadcast";

export function useRoomHubController(groupId: string, initialData: RoomHubPayload) {
  const router = useRouter();
  const [state, dispatch] = useReducer(
    roomHubReducer,
    initialData,
    createInitialRoomHubState,
  );

  const [loadingMorePhotos, setLoadingMorePhotos] = useState(false);
  const [photosLoadError, setPhotosLoadError] = useState<string | null>(null);
  const [loadingOlderComments, setLoadingOlderComments] = useState(false);
  const [commentsLoadError, setCommentsLoadError] = useState<string | null>(null);

  const [uploadOpen, setUploadOpen] = useState(false);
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

  const resumedRef = useRef(false);
  const viewerIdRef = useRef<string | null>(initialData.viewerId ?? null);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dataRef = useRef<RoomHubPayload>(initialData);

  const roomAbortRef = useRef<AbortController | null>(null);
  const roomSeqRef = useRef(0);
  const photosAbortRef = useRef<AbortController | null>(null);
  const photosSeqRef = useRef(0);
  const photosEpochRef = useRef(0);
  const commentsAbortRef = useRef<AbortController | null>(null);
  const commentsSeqRef = useRef(0);
  const commentsEpochRef = useRef(0);
  const inviteInFlightRef = useRef(false);
  const deletingPhotoIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    viewerIdRef.current = state.data.viewerId ?? null;
    dataRef.current = state.data;
  }, [state.data]);

  useEffect(() => {
    if (!qrInviteUrl || typeof window === "undefined") return;
    if (!state.data.activeInviteToken) {
      setQrInviteUrl(null);
      return;
    }
    const latestUrl = `${window.location.origin}/invite/${state.data.activeInviteToken}`;
    if (qrInviteUrl !== latestUrl) {
      setQrInviteUrl(latestUrl);
    }
  }, [state.data.activeInviteToken, qrInviteUrl]);

  useEffect(() => {
    dispatch({ type: "hydrate", payload: initialData });
  }, [initialData]);

  useEffect(() => {
    if (!state.liveNotice) return;
    const timer = setTimeout(() => dispatch({ type: "clear_live_notice" }), 7_000);
    return () => clearTimeout(timer);
  }, [state.liveNotice]);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      roomAbortRef.current?.abort();
      photosAbortRef.current?.abort();
      commentsAbortRef.current?.abort();
    };
  }, []);

  const refreshRoom = useCallback(async () => {
    roomAbortRef.current?.abort();
    const controller = new AbortController();
    roomAbortRef.current = controller;
    const seq = ++roomSeqRef.current;

    try {
      const res = await fetch(`/api/groups/${groupId}/hub`, {
        cache: "no-store",
        signal: controller.signal,
      });
      if (seq !== roomSeqRef.current) return;
      if (res.status === 404) {
        dispatch({ type: "room_deleted" });
        return;
      }
      if (res.status === 403) {
        dispatch({ type: "removed_from_room" });
        return;
      }
      if (!res.ok) return;
      const next = (await res.json()) as RoomHubPayload;
      if (seq !== roomSeqRef.current) return;
      photosEpochRef.current += 1;
      commentsEpochRef.current += 1;
      dispatch({ type: "apply_room_refresh", payload: next });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      // Sẽ đồng bộ lại khi mạng ổn định
    }
  }, [groupId]);

  const refreshPhotosOnly = useCallback(async () => {
    photosAbortRef.current?.abort();
    const controller = new AbortController();
    photosAbortRef.current = controller;
    const seq = ++photosSeqRef.current;

    try {
      const res = await fetch(`/api/groups/${groupId}/photos?mode=flat&limit=12`, {
        cache: "no-store",
        signal: controller.signal,
      });
      if (seq !== photosSeqRef.current) return;
      if (res.status === 404) {
        dispatch({ type: "room_deleted" });
        return;
      }
      if (res.status === 403) {
        dispatch({ type: "removed_from_room" });
        return;
      }
      if (!res.ok) return;
      const json = (await res.json()) as {
        items?: LunchPhoto[];
        nextCursor?: string | null;
        hasMore?: boolean;
        totalCount?: number;
      };
      if (seq !== photosSeqRef.current) return;
      photosEpochRef.current += 1;
      dispatch({
        type: "apply_photos_refresh",
        items: json.items ?? [],
        nextCursor: json.nextCursor ?? null,
        hasMore: Boolean(json.hasMore),
        totalCount: json.totalCount,
        viewerId: viewerIdRef.current,
        noticeId: Date.now(),
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
    }
  }, [groupId]);

  const refreshCommentsOnly = useCallback(async () => {
    commentsAbortRef.current?.abort();
    const controller = new AbortController();
    commentsAbortRef.current = controller;
    const seq = ++commentsSeqRef.current;

    try {
      const res = await fetch(`/api/groups/${groupId}/comments?limit=20`, {
        cache: "no-store",
        signal: controller.signal,
      });
      if (seq !== commentsSeqRef.current) return;
      if (res.status === 404) {
        dispatch({ type: "room_deleted" });
        return;
      }
      if (res.status === 403) {
        dispatch({ type: "removed_from_room" });
        return;
      }
      if (!res.ok) return;
      const json = (await res.json()) as {
        items?: RoomComment[];
        nextCursor?: string | null;
        hasMore?: boolean;
        totalCount?: number;
      };
      if (seq !== commentsSeqRef.current) return;
      commentsEpochRef.current += 1;
      dispatch({
        type: "apply_comments_refresh",
        items: json.items ?? [],
        nextCursor: json.nextCursor ?? null,
        hasMore: Boolean(json.hasMore),
        totalCount: json.totalCount,
        viewerId: viewerIdRef.current,
        noticeId: Date.now(),
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
    }
  }, [groupId]);

  const handleRoomSyncEvent = useCallback(
    (event: RoomSyncBroadcastEvent) => {
      const outcome = applyBroadcastEvent(event, viewerIdRef.current);
      if (outcome.action) {
        dispatch(outcome.action);
      }
      if (outcome.shouldRefreshRoom) {
        void refreshRoom();
      }
      if (outcome.shouldRefreshRouter) {
        router.refresh();
      }
    },
    [refreshRoom, router],
  );

  const loadMorePhotos = useCallback(async () => {
    if (!state.photosHasMore || !state.photosNextCursor || loadingMorePhotos) return;
    const epoch = photosEpochRef.current;
    setLoadingMorePhotos(true);
    setPhotosLoadError(null);
    try {
      const res = await fetch(
        `/api/groups/${groupId}/photos?mode=flat&cursor=${encodeURIComponent(state.photosNextCursor)}&limit=12`,
        { cache: "no-store" },
      );
      if (epoch !== photosEpochRef.current) return;
      if (!res.ok) {
        setPhotosLoadError("Không thể tải thêm ảnh. Bấm để thử lại.");
        return;
      }
      const json = (await res.json()) as {
        items?: LunchPhoto[];
        nextCursor?: string | null;
        hasMore?: boolean;
      };
      if (epoch !== photosEpochRef.current) return;
      dispatch({
        type: "append_photos_page",
        items: json.items ?? [],
        nextCursor: json.nextCursor ?? null,
        hasMore: Boolean(json.hasMore),
      });
    } catch {
      if (epoch === photosEpochRef.current) {
        setPhotosLoadError("Mất kết nối khi tải thêm ảnh.");
      }
    } finally {
      setLoadingMorePhotos(false);
    }
  }, [groupId, state.photosHasMore, state.photosNextCursor, loadingMorePhotos]);

  const loadOlderComments = useCallback(async () => {
    if (!state.commentsHasMore || !state.commentsNextCursor || loadingOlderComments) return;
    const epoch = commentsEpochRef.current;
    setLoadingOlderComments(true);
    setCommentsLoadError(null);
    try {
      const res = await fetch(
        `/api/groups/${groupId}/comments?before=${encodeURIComponent(state.commentsNextCursor)}&limit=20`,
        { cache: "no-store" },
      );
      if (epoch !== commentsEpochRef.current) return;
      if (!res.ok) {
        setCommentsLoadError("Không thể tải thêm bình luận.");
        return;
      }
      const json = (await res.json()) as {
        items?: RoomComment[];
        nextCursor?: string | null;
        hasMore?: boolean;
      };
      if (epoch !== commentsEpochRef.current) return;
      dispatch({
        type: "prepend_comments_page",
        items: json.items ?? [],
        nextCursor: json.nextCursor ?? null,
        hasMore: Boolean(json.hasMore),
      });
    } catch {
      if (epoch === commentsEpochRef.current) {
        setCommentsLoadError("Mất kết nối khi tải bình luận cũ.");
      }
    } finally {
      setLoadingOlderComments(false);
    }
  }, [groupId, state.commentsHasMore, state.commentsNextCursor, loadingOlderComments]);

  const { onlineCount } = useGroupRealtime(
    groupId,
    {
      onMembersChange: () => void refreshRoom(),
      onPhotosChange: () => void refreshPhotosOnly(),
      onCommentsChange: () => void refreshCommentsOnly(),
      onRoomSyncEvent: handleRoomSyncEvent,
    },
    state.data.isMember && !state.roomDeleted && !state.removedFromRoom,
    state.data.viewerId ?? null,
  );

  const ensureInviteUrl = useCallback(async (): Promise<string | null> => {
    const current = dataRef.current;
    if (typeof window === "undefined" || !current.isOwner) return null;
    if (current.activeInviteToken) {
      return `${window.location.origin}/invite/${current.activeInviteToken}`;
    }
    if (inviteInFlightRef.current) return null;

    inviteInFlightRef.current = true;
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
      dispatch({ type: "set_invite_token", token });
      return `${window.location.origin}/invite/${token}`;
    } catch {
      setErrorMessage("Mất kết nối khi tạo link mời.");
      return null;
    } finally {
      inviteInFlightRef.current = false;
      setInviteBusy(false);
    }
  }, [groupId]);

  const handleShareInvite = useCallback(async () => {
    const inviteUrl = await ensureInviteUrl();
    if (!inviteUrl) return;
    const roomName = dataRef.current.group.name;

    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: `Mời tham gia phòng ${roomName}`,
          text: `Tham gia phòng "${roomName}" trên Đi Đâu Đây để xem ảnh và trò chuyện nhé:`,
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
  }, [ensureInviteUrl]);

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
      const json = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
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
    if (
      !state.data.isAuthenticated ||
      state.data.isMember ||
      state.data.isExpired ||
      resumedRef.current
    ) {
      return;
    }
    const pending = consumePendingAuthAction(
      (a): a is Extract<PendingAuthAction, { type: "join_room" }> =>
        a.type === "join_room" && a.source === "room" && a.groupId === groupId,
    );
    if (!pending) return;
    resumedRef.current = true;
    void joinRoomDirectly();
  }, [
    state.data.isAuthenticated,
    state.data.isMember,
    state.data.isExpired,
    groupId,
    joinRoomDirectly,
  ]);

  const handleJoinClick = useCallback(() => {
    if (!dataRef.current.isAuthenticated) {
      setAuthModalOpen(true);
      return;
    }
    void joinRoomDirectly();
  }, [joinRoomDirectly]);

  const handleToggleLike = useCallback(
    async (photoId: string) => {
      const current = dataRef.current;
      if (!current.isMember || likingPhotoIds[photoId]) return;
      const targetPhoto = current.photos.find((p) => p.id === photoId);
      if (!targetPhoto) return;

      const prevLiked = targetPhoto.likedByMe;
      const prevCount = targetPhoto.likeCount;

      setErrorMessage(null);
      setLikingPhotoIds((prev) => ({ ...prev, [photoId]: true }));
      dispatch({ type: "photo_like_optimistic", photoId });

      try {
        const res = await fetch(`/api/groups/${groupId}/photos/${photoId}/like`, {
          method: "POST",
        });
        const json = (await res.json().catch(() => ({}))) as {
          liked?: boolean;
          likeCount?: number;
          error?: { message?: string };
        };
        if (!res.ok) {
          dispatch({ type: "photo_like_rollback", photoId, prevLiked, prevCount });
          setErrorMessage(json.error?.message || "Không thể thả tim lúc này.");
          return;
        }
        const liked = Boolean(json.liked);
        trackEvent("photo_liked", { liked });
        dispatch({
          type: "photo_like_confirmed",
          photoId,
          liked,
          likeCount: Number(json.likeCount ?? 0),
        });
      } catch {
        // Rollback cục bộ trực tiếp (hoạt động cả khi mất mạng và ở trang 2+)
        dispatch({ type: "photo_like_rollback", photoId, prevLiked, prevCount });
        setErrorMessage("Mất kết nối khi thả tim. Vui lòng thử lại.");
      } finally {
        setLikingPhotoIds((prev) => {
          const next = { ...prev };
          delete next[photoId];
          return next;
        });
      }
    },
    [groupId, likingPhotoIds],
  );

  const handleDeletePhoto = useCallback(
    async (photoId: string) => {
      if (deletingPhotoIdsRef.current.has(photoId)) return;
      deletingPhotoIdsRef.current.add(photoId);
      setErrorMessage(null);
      let res: Response;
      try {
        try {
          res = await fetch(`/api/groups/${groupId}/photos/${photoId}`, {
            method: "DELETE",
          });
        } catch {
          const msg = "Mất kết nối mạng khi xóa ảnh. Vui lòng thử lại.";
          setErrorMessage(msg);
          throw new Error(msg);
        }
        if (!res.ok) {
          const json = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
          const msg = json.error?.message || "Không thể xóa ảnh.";
          setErrorMessage(msg);
          throw new Error(msg);
        }
        dispatch({ type: "photo_deleted", photoId });
      } finally {
        deletingPhotoIdsRef.current.delete(photoId);
      }
    },
    [groupId],
  );

  const handleSubmitComment = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      const trimmed = commentText.trim();
      if (!trimmed || !dataRef.current.isMember || postingComment) return;

      setPostingComment(true);
      setErrorMessage(null);
      try {
        const res = await fetch(`/api/groups/${groupId}/comments`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content: trimmed }),
        });
        const json = (await res.json().catch(() => ({}))) as {
          comment?: RoomComment;
          error?: { message?: string };
        };
        if (!res.ok || !json.comment) {
          setErrorMessage(json.error?.message || "Không thể gửi bình luận.");
          return;
        }
        trackEvent("comment_posted");
        setCommentText("");
        dispatch({ type: "comment_added", comment: json.comment });
      } catch {
        setErrorMessage("Mất kết nối khi gửi bình luận.");
      } finally {
        setPostingComment(false);
      }
    },
    [commentText, groupId, postingComment],
  );

  const handleDeleteComment = useCallback(
    async (commentId: string) => {
      if (deletingCommentId) return;
      setDeletingCommentId(commentId);
      setErrorMessage(null);
      try {
        const res = await fetch(`/api/groups/${groupId}/comments/${commentId}`, {
          method: "DELETE",
        });
        if (!res.ok) {
          const json = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
          setErrorMessage(json.error?.message || "Không thể xóa bình luận.");
          return;
        }
        dispatch({ type: "comment_deleted", commentId });
      } catch {
        setErrorMessage("Mất kết nối khi xóa bình luận. Vui lòng thử lại.");
      } finally {
        setDeletingCommentId(null);
      }
    },
    [deletingCommentId, groupId],
  );

  const handleUploadedPhoto = useCallback((photo: LunchPhoto) => {
    dispatch({ type: "photo_uploaded", photo });
  }, []);

  const clearError = useCallback(() => setErrorMessage(null), []);
  const clearLiveNotice = useCallback(() => dispatch({ type: "clear_live_notice" }), []);
  const setActivePhotoId = useCallback(
    (photoId: string | null) => dispatch({ type: "set_active_photo_id", photoId }),
    [],
  );

  return {
    state,
    onlineCount,
    loadingMorePhotos,
    photosLoadError,
    loadingOlderComments,
    commentsLoadError,
    uploadOpen,
    setUploadOpen,
    authModalOpen,
    setAuthModalOpen,
    joining,
    commentText,
    setCommentText,
    postingComment,
    deletingCommentId,
    likingPhotoIds,
    inviteBusy,
    inviteCopied,
    qrInviteUrl,
    setQrInviteUrl,
    errorMessage,
    clearError,
    clearLiveNotice,
    setActivePhotoId,
    loadMorePhotos,
    loadOlderComments,
    handleShareInvite,
    handleOpenQr,
    handleJoinClick,
    joinRoomDirectly,
    handleToggleLike,
    handleDeletePhoto,
    handleSubmitComment,
    handleDeleteComment,
    handleUploadedPhoto,
  };
}


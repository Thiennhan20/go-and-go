import type { LunchPhoto, RoomComment, RoomHubPayload } from "@/lib/domain/types";
import type { RoomSyncBroadcastEvent } from "@/lib/supabase/realtime-broadcast";

export interface RoomHubState {
  data: RoomHubPayload;
  photosNextCursor: string | null;
  photosHasMore: boolean;
  totalPhotoCount: number;
  commentsNextCursor: string | null;
  commentsHasMore: boolean;
  totalCommentCount: number;
  roomDeleted: boolean;
  removedFromRoom: boolean;
  activePhotoId: string | null;
  liveNotice: {
    id: number;
    text: string;
    targetId: "room-photos" | "room-comments";
  } | null;
}

export type RoomHubAction =
  | { type: "hydrate"; payload: RoomHubPayload }
  | {
      type: "apply_room_refresh";
      payload: RoomHubPayload;
    }
  | {
      type: "apply_photos_refresh";
      items: LunchPhoto[];
      nextCursor: string | null;
      hasMore: boolean;
      totalCount?: number;
      viewerId: string | null;
      noticeId: number;
    }
  | {
      type: "append_photos_page";
      items: LunchPhoto[];
      nextCursor: string | null;
      hasMore: boolean;
    }
  | {
      type: "apply_comments_refresh";
      items: RoomComment[];
      nextCursor: string | null;
      hasMore: boolean;
      totalCount?: number;
      viewerId: string | null;
      noticeId: number;
    }
  | {
      type: "prepend_comments_page";
      items: RoomComment[];
      nextCursor: string | null;
      hasMore: boolean;
    }
  | { type: "photo_uploaded"; photo: LunchPhoto }
  | { type: "photo_deleted"; photoId: string }
  | { type: "photos_deleted"; photoIds: string[] }
  | { type: "photo_like_optimistic"; photoId: string }
  | { type: "photo_like_confirmed"; photoId: string; liked: boolean; likeCount: number }
  | { type: "photo_like_rollback"; photoId: string; prevLiked: boolean; prevCount: number }
  | { type: "photo_like_broadcast"; photoId: string; likeCount: number }
  | { type: "comment_added"; comment: RoomComment }
  | { type: "comment_deleted"; commentId: string }
  | { type: "comments_deleted"; commentIds: string[] }
  | { type: "set_invite_token"; token: string }
  | { type: "room_deleted" }
  | { type: "removed_from_room" }
  | { type: "set_active_photo_id"; photoId: string | null }
  | { type: "set_live_notice"; notice: RoomHubState["liveNotice"] }
  | { type: "clear_live_notice" };

export function createInitialRoomHubState(initialData: RoomHubPayload): RoomHubState {
  return {
    data: initialData,
    photosNextCursor: initialData.photosNextCursor ?? null,
    photosHasMore: Boolean(initialData.photosHasMore),
    totalPhotoCount: initialData.totalPhotoCount ?? initialData.photos.length,
    commentsNextCursor: initialData.commentsNextCursor ?? null,
    commentsHasMore: Boolean(initialData.commentsHasMore),
    totalCommentCount: initialData.totalCommentCount ?? initialData.comments.length,
    roomDeleted: false,
    removedFromRoom: false,
    activePhotoId: null,
    liveNotice: null,
  };
}

/**
 * Ghép trang ảnh mới nhất (DESC theo createdAt, id) với danh sách hiện tại:
 * - Nếu có giao nhau (overlap) với cửa sổ mới: giữ các ảnh trang 2+ đã tải, cập nhật item cũ
 *   trong cửa sổ mới (xóa item đã bị gỡ trong cửa sổ đó) và KHÔNG làm mất item giữa.
 * - Nếu KHÔNG có giao nhau (rớt mạng lâu có >1 trang ảnh mới): thay thế sạch bằng trang 1 mới
 *   cùng nextCursor/hasMore của server để tuyệt đối không tạo lỗ hổng lịch sử.
 */
export function mergeLatestPhotosPage(params: {
  prev: LunchPhoto[];
  prevNextCursor: string | null;
  prevHasMore: boolean;
  incoming: LunchPhoto[];
  incomingNextCursor: string | null;
  incomingHasMore: boolean;
  viewerId?: string | null;
  isOwner?: boolean;
  /** @deprecated Dùng cặp viewerId + isOwner để tính lại cả khi hạ quyền chủ phòng. */
  canDeleteAllAsOwner?: boolean;
}): {
  photos: LunchPhoto[];
  nextCursor: string | null;
  hasMore: boolean;
  resetFromGap: boolean;
} {
  const {
    prev,
    prevNextCursor,
    prevHasMore,
    incoming,
    incomingNextCursor,
    incomingHasMore,
    viewerId,
    isOwner,
    canDeleteAllAsOwner,
  } = params;

  // Khi server trả về toàn bộ danh sách (hasMore = false) -> tin tuyệt đối server để loại bỏ item đã xóa (BUG 04)
  if (!incomingHasMore) {
    return {
      photos: incoming,
      nextCursor: null,
      hasMore: false,
      resetFromGap: false,
    };
  }

  if (prev.length === 0) {
    return {
      photos: incoming,
      nextCursor: incomingNextCursor,
      hasMore: incomingHasMore,
      resetFromGap: false,
    };
  }
  if (incoming.length === 0) {
    return {
      photos: [],
      nextCursor: null,
      hasMore: false,
      resetFromGap: false,
    };
  }

  const prevIds = new Set(prev.map((p) => p.id));
  const freshIds = new Set(incoming.map((p) => p.id));
  const hasOverlap = incoming.some((p) => prevIds.has(p.id));

  // Nếu không còn giao nhau (rớt mạng >1 trang mới) -> reset tránh lỗ hổng
  if (!hasOverlap && incomingHasMore) {
    return {
      photos: incoming,
      nextCursor: incomingNextCursor,
      hasMore: incomingHasMore,
      resetFromGap: true,
    };
  }

  const oldestFresh = incoming[incoming.length - 1];
  const oldestFreshMs = new Date(oldestFresh.createdAt).getTime();

  // Chỉ giữ các ảnh cũ hơn ảnh cuối của cửa sổ mới để ảnh đã xóa trong cửa sổ mới biến mất ngay
  const preservedOlder = prev
    .filter((p) => {
      if (freshIds.has(p.id)) return false;
      const ms = new Date(p.createdAt).getTime();
      if (ms < oldestFreshMs) return true;
      if (ms === oldestFreshMs && p.id < oldestFresh.id) return true;
      return false;
    })
    .map((p) => {
      if (isOwner !== undefined && viewerId !== undefined) {
        return {
          ...p,
          canDelete: Boolean(viewerId && (isOwner || p.uploadedBy === viewerId)),
        };
      }
      if (canDeleteAllAsOwner !== undefined) {
        return canDeleteAllAsOwner ? { ...p, canDelete: true } : p;
      }
      return p;
    });

  const keepOlderCursor = preservedOlder.length > 0 && hasOverlap;
  return {
    photos: [...incoming, ...preservedOlder],
    nextCursor: keepOlderCursor ? prevNextCursor : incomingNextCursor,
    hasMore: keepOlderCursor ? prevHasMore : incomingHasMore,
    resetFromGap: false,
  };
}

/**
 * Ghép cửa sổ bình luận mới nhất (ASC theo createdAt, id) với danh sách hiện tại.
 */
export function mergeLatestCommentsPage(params: {
  prev: RoomComment[];
  prevNextCursor: string | null;
  prevHasMore: boolean;
  incoming: RoomComment[];
  incomingNextCursor: string | null;
  incomingHasMore: boolean;
  viewerId?: string | null;
  isOwner?: boolean;
  /** @deprecated Dùng cặp viewerId + isOwner để tính lại cả khi hạ quyền chủ phòng. */
  canDeleteAllAsOwner?: boolean;
}): {
  comments: RoomComment[];
  nextCursor: string | null;
  hasMore: boolean;
  resetFromGap: boolean;
} {
  const {
    prev,
    prevNextCursor,
    prevHasMore,
    incoming,
    incomingNextCursor,
    incomingHasMore,
    viewerId,
    isOwner,
    canDeleteAllAsOwner,
  } = params;

  // Khi server trả về toàn bộ danh sách (hasMore = false) -> tin tuyệt đối server để loại bỏ item đã xóa (BUG 04)
  if (!incomingHasMore) {
    return {
      comments: incoming,
      nextCursor: null,
      hasMore: false,
      resetFromGap: false,
    };
  }

  if (prev.length === 0) {
    return {
      comments: incoming,
      nextCursor: incomingNextCursor,
      hasMore: incomingHasMore,
      resetFromGap: false,
    };
  }
  if (incoming.length === 0) {
    return {
      comments: [],
      nextCursor: null,
      hasMore: false,
      resetFromGap: false,
    };
  }

  const prevIds = new Set(prev.map((c) => c.id));
  const freshIds = new Set(incoming.map((c) => c.id));
  const hasOverlap = incoming.some((c) => prevIds.has(c.id));

  if (!hasOverlap && incomingHasMore) {
    return {
      comments: incoming,
      nextCursor: incomingNextCursor,
      hasMore: incomingHasMore,
      resetFromGap: true,
    };
  }

  const oldestFresh = incoming[0];
  const oldestFreshMs = new Date(oldestFresh.createdAt).getTime();

  const preservedOlder = prev
    .filter((c) => {
      if (freshIds.has(c.id)) return false;
      const ms = new Date(c.createdAt).getTime();
      if (ms < oldestFreshMs) return true;
      if (ms === oldestFreshMs && c.id < oldestFresh.id) return true;
      return false;
    })
    .map((c) => {
      if (isOwner !== undefined && viewerId !== undefined) {
        return {
          ...c,
          canDelete: Boolean(viewerId && (isOwner || c.userId === viewerId)),
        };
      }
      if (canDeleteAllAsOwner !== undefined) {
        return canDeleteAllAsOwner ? { ...c, canDelete: true } : c;
      }
      return c;
    });

  const keepOlderCursor = preservedOlder.length > 0 && hasOverlap;
  return {
    comments: [...preservedOlder, ...incoming],
    nextCursor: keepOlderCursor ? prevNextCursor : incomingNextCursor,
    hasMore: keepOlderCursor ? prevHasMore : incomingHasMore,
    resetFromGap: false,
  };
}

function removePhotoIds(state: RoomHubState, idsToRemove: string[]): RoomHubState {
  if (idsToRemove.length === 0) return state;
  const removeSet = new Set(idsToRemove);
  const nextPhotos = state.data.photos.filter((p) => !removeSet.has(p.id));
  const removedCount = state.data.photos.length - nextPhotos.length;
  if (removedCount === 0) return state;

  const nextActivePhotoId =
    state.activePhotoId && removeSet.has(state.activePhotoId) ? null : state.activePhotoId;

  return {
    ...state,
    data: { ...state.data, photos: nextPhotos },
    totalPhotoCount: Math.max(nextPhotos.length, state.totalPhotoCount - removedCount),
    activePhotoId: nextActivePhotoId,
  };
}

function removeCommentIds(state: RoomHubState, idsToRemove: string[]): RoomHubState {
  if (idsToRemove.length === 0) return state;
  const removeSet = new Set(idsToRemove);
  const nextComments = state.data.comments.filter((c) => !removeSet.has(c.id));
  const removedCount = state.data.comments.length - nextComments.length;
  if (removedCount === 0) return state;

  return {
    ...state,
    data: { ...state.data, comments: nextComments },
    totalCommentCount: Math.max(nextComments.length, state.totalCommentCount - removedCount),
  };
}

export function roomHubReducer(state: RoomHubState, action: RoomHubAction): RoomHubState {
  switch (action.type) {
    case "hydrate":
      return {
        ...createInitialRoomHubState(action.payload),
        activePhotoId:
          state.activePhotoId && action.payload.photos.some((p) => p.id === state.activePhotoId)
            ? state.activePhotoId
            : null,
      };

    case "apply_room_refresh": {
      const next = action.payload;
      const wasMember = state.data.isMember;
      const nextRemoved = wasMember && !next.isMember;

      const photoMerge = mergeLatestPhotosPage({
        prev: state.data.photos,
        prevNextCursor: state.photosNextCursor,
        prevHasMore: state.photosHasMore,
        incoming: next.photos,
        incomingNextCursor: next.photosNextCursor ?? null,
        incomingHasMore: Boolean(next.photosHasMore),
        viewerId: next.viewerId ?? state.data.viewerId ?? null,
        isOwner: next.isOwner,
      });

      const commentMerge = mergeLatestCommentsPage({
        prev: state.data.comments,
        prevNextCursor: state.commentsNextCursor,
        prevHasMore: state.commentsHasMore,
        incoming: next.comments,
        incomingNextCursor: next.commentsNextCursor ?? null,
        incomingHasMore: Boolean(next.commentsHasMore),
        viewerId: next.viewerId ?? state.data.viewerId ?? null,
        isOwner: next.isOwner,
      });

      const activeStillExists =
        !state.activePhotoId || photoMerge.photos.some((p) => p.id === state.activePhotoId);

      return {
        ...state,
        data: {
          ...next,
          photos: photoMerge.photos,
          comments: commentMerge.comments,
        },
        photosNextCursor: photoMerge.nextCursor,
        photosHasMore: photoMerge.hasMore,
        totalPhotoCount:
          typeof next.totalPhotoCount === "number"
            ? Math.max(0, next.totalPhotoCount)
            : photoMerge.photos.length,
        commentsNextCursor: commentMerge.nextCursor,
        commentsHasMore: commentMerge.hasMore,
        totalCommentCount:
          typeof next.totalCommentCount === "number"
            ? Math.max(0, next.totalCommentCount)
            : commentMerge.comments.length,
        removedFromRoom: nextRemoved ? true : state.removedFromRoom,
        activePhotoId: activeStillExists ? state.activePhotoId : null,
      };
    }

    case "apply_photos_refresh": {
      const prevIds = new Set(state.data.photos.map((p) => p.id));
      const addedPhotosCount = action.items.filter((p) => !prevIds.has(p.id)).length;
      const hasNewFromOther = action.items.some(
        (p) => !prevIds.has(p.id) && p.uploadedBy !== action.viewerId,
      );

      const merged = mergeLatestPhotosPage({
        prev: state.data.photos,
        prevNextCursor: state.photosNextCursor,
        prevHasMore: state.photosHasMore,
        incoming: action.items,
        incomingNextCursor: action.nextCursor,
        incomingHasMore: action.hasMore,
        viewerId: action.viewerId,
        isOwner: state.data.isOwner,
      });

      const activeStillExists =
        !state.activePhotoId || merged.photos.some((p) => p.id === state.activePhotoId);
      const nextTotal =
        typeof action.totalCount === "number"
          ? Math.max(0, action.totalCount)
          : !merged.hasMore
            ? merged.photos.length
            : Math.max(merged.photos.length, state.totalPhotoCount + addedPhotosCount);

      return {
        ...state,
        data: { ...state.data, photos: merged.photos },
        photosNextCursor: merged.nextCursor,
        photosHasMore: merged.hasMore,
        totalPhotoCount: nextTotal,
        activePhotoId: activeStillExists ? state.activePhotoId : null,
        liveNotice: hasNewFromOther
          ? { id: action.noticeId, text: "Có ảnh check-in mới ↓", targetId: "room-photos" }
          : state.liveNotice,
      };
    }

    case "append_photos_page": {
      const seen = new Set(state.data.photos.map((p) => p.id));
      const nextPhotos = [
        ...state.data.photos,
        ...action.items.filter((p) => !seen.has(p.id)),
      ];
      return {
        ...state,
        data: { ...state.data, photos: nextPhotos },
        photosNextCursor: action.nextCursor,
        photosHasMore: action.hasMore,
        totalPhotoCount: !action.hasMore
          ? nextPhotos.length
          : Math.max(state.totalPhotoCount, nextPhotos.length),
      };
    }

    case "apply_comments_refresh": {
      const prevIds = new Set(state.data.comments.map((c) => c.id));
      const addedCommentsCount = action.items.filter((c) => !prevIds.has(c.id)).length;
      const hasNewFromOther = action.items.some(
        (c) => !prevIds.has(c.id) && c.userId !== action.viewerId,
      );

      const merged = mergeLatestCommentsPage({
        prev: state.data.comments,
        prevNextCursor: state.commentsNextCursor,
        prevHasMore: state.commentsHasMore,
        incoming: action.items,
        incomingNextCursor: action.nextCursor,
        incomingHasMore: action.hasMore,
        viewerId: action.viewerId,
        isOwner: state.data.isOwner,
      });

      const nextTotal =
        typeof action.totalCount === "number"
          ? Math.max(0, action.totalCount)
          : !merged.hasMore
            ? merged.comments.length
            : Math.max(merged.comments.length, state.totalCommentCount + addedCommentsCount);

      return {
        ...state,
        data: { ...state.data, comments: merged.comments },
        commentsNextCursor: merged.nextCursor,
        commentsHasMore: merged.hasMore,
        totalCommentCount: nextTotal,
        liveNotice: hasNewFromOther
          ? { id: action.noticeId, text: "Có bình luận mới ↓", targetId: "room-comments" }
          : state.liveNotice,
      };
    }

    case "prepend_comments_page": {
      const seen = new Set(state.data.comments.map((c) => c.id));
      const olderUnique = action.items.filter((c) => !seen.has(c.id));
      const nextComments = [...olderUnique, ...state.data.comments];
      return {
        ...state,
        data: { ...state.data, comments: nextComments },
        commentsNextCursor: action.nextCursor,
        commentsHasMore: action.hasMore,
        totalCommentCount: !action.hasMore
          ? nextComments.length
          : Math.max(state.totalCommentCount, nextComments.length),
      };
    }

    case "photo_uploaded": {
      const alreadyExists = state.data.photos.some((p) => p.id === action.photo.id);
      const nextPhotos = [
        action.photo,
        ...state.data.photos.filter((p) => p.id !== action.photo.id),
      ];
      return {
        ...state,
        data: { ...state.data, photos: nextPhotos },
        totalPhotoCount: alreadyExists
          ? state.totalPhotoCount
          : Math.max(nextPhotos.length, state.totalPhotoCount + 1),
      };
    }

    case "photo_deleted":
      return removePhotoIds(state, [action.photoId]);

    case "photos_deleted":
      return removePhotoIds(state, action.photoIds);

    case "photo_like_optimistic":
      return {
        ...state,
        data: {
          ...state.data,
          photos: state.data.photos.map((ph) =>
            ph.id === action.photoId
              ? {
                  ...ph,
                  likedByMe: !ph.likedByMe,
                  likeCount: Math.max(0, ph.likeCount + (ph.likedByMe ? -1 : 1)),
                }
              : ph,
          ),
        },
      };

    case "photo_like_confirmed":
      return {
        ...state,
        data: {
          ...state.data,
          photos: state.data.photos.map((ph) =>
            ph.id === action.photoId
              ? { ...ph, likedByMe: action.liked, likeCount: Math.max(0, action.likeCount) }
              : ph,
          ),
        },
      };

    case "photo_like_rollback":
      return {
        ...state,
        data: {
          ...state.data,
          photos: state.data.photos.map((ph) =>
            ph.id === action.photoId
              ? { ...ph, likedByMe: action.prevLiked, likeCount: Math.max(0, action.prevCount) }
              : ph,
          ),
        },
      };

    case "photo_like_broadcast":
      return {
        ...state,
        data: {
          ...state.data,
          photos: state.data.photos.map((ph) =>
            ph.id === action.photoId
              ? { ...ph, likeCount: Math.max(0, action.likeCount) }
              : ph,
          ),
        },
      };

    case "comment_added": {
      if (state.data.comments.some((c) => c.id === action.comment.id)) {
        return state;
      }
      const nextComments = [...state.data.comments, action.comment];
      return {
        ...state,
        data: { ...state.data, comments: nextComments },
        totalCommentCount: Math.max(nextComments.length, state.totalCommentCount + 1),
      };
    }

    case "comment_deleted":
      return removeCommentIds(state, [action.commentId]);

    case "comments_deleted":
      return removeCommentIds(state, action.commentIds);

    case "set_invite_token":
      return {
        ...state,
        data: { ...state.data, activeInviteToken: action.token },
      };

    case "room_deleted":
      return {
        ...state,
        roomDeleted: true,
        activePhotoId: null,
      };

    case "removed_from_room":
      return {
        ...state,
        removedFromRoom: true,
        activePhotoId: null,
        data: { ...state.data, isMember: false, isOwner: false, myRole: null },
      };

    case "set_active_photo_id":
      return { ...state, activePhotoId: action.photoId };

    case "set_live_notice":
      return { ...state, liveNotice: action.notice };

    case "clear_live_notice":
      return { ...state, liveNotice: null };

    default:
      return state;
  }
}

export function applyBroadcastEvent(
  event: RoomSyncBroadcastEvent,
  viewerId: string | null,
): { action: RoomHubAction | null; shouldRefreshRoom: boolean; shouldRefreshRouter: boolean } {
  switch (event.kind) {
    case "photo_deleted":
      return {
        action: { type: "photo_deleted", photoId: event.photoId },
        shouldRefreshRoom: false,
        shouldRefreshRouter: false,
      };
    case "photos_deleted":
      return {
        action: { type: "photos_deleted", photoIds: event.photoIds },
        shouldRefreshRoom: false,
        shouldRefreshRouter: false,
      };
    case "comment_deleted":
      return {
        action: { type: "comment_deleted", commentId: event.commentId },
        shouldRefreshRoom: false,
        shouldRefreshRouter: false,
      };
    case "comments_deleted":
      return {
        action: { type: "comments_deleted", commentIds: event.commentIds },
        shouldRefreshRoom: false,
        shouldRefreshRouter: false,
      };
    case "photo_like_changed":
      return {
        action: {
          type: "photo_like_broadcast",
          photoId: event.photoId,
          likeCount: event.likeCount,
        },
        shouldRefreshRoom: false,
        shouldRefreshRouter: false,
      };
    case "room_deleted":
      return {
        action: { type: "room_deleted" },
        shouldRefreshRoom: false,
        shouldRefreshRouter: false,
      };
    case "member_removed":
      if (viewerId && event.userId === viewerId) {
        return {
          action: { type: "removed_from_room" },
          shouldRefreshRoom: false,
          shouldRefreshRouter: true,
        };
      }
      return { action: null, shouldRefreshRoom: true, shouldRefreshRouter: false };
    case "owner_transferred":
      return { action: null, shouldRefreshRoom: true, shouldRefreshRouter: true };
    case "room_updated":
      return { action: null, shouldRefreshRoom: true, shouldRefreshRouter: true };
    default:
      return { action: null, shouldRefreshRoom: false, shouldRefreshRouter: false };
  }
}


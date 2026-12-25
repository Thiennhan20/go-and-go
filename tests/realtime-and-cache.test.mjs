import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mergeUniqueById, prependUniqueById } from "../src/lib/client/pagination.ts";
import {
  applyBroadcastEvent,
  createInitialRoomHubState,
  mergeLatestCommentsPage,
  mergeLatestPhotosPage,
  roomHubReducer,
} from "../src/lib/client/room-hub-state.ts";
import { formatVietnamSmartTimestamp } from "../src/lib/domain/timezone.ts";
import {
  parseNamespaceVersion,
  unwrapVersionedEnvelope,
  writeVersionedEnvelopeIfFresh,
} from "../src/lib/redis/versioned-envelope.ts";

function makePhoto(id, createdAt, overrides = {}) {
  return {
    id,
    groupId: "g1",
    uploadedBy: "u1",
    uploaderName: "Minh",
    uploaderAvatarUrl: null,
    imageUrl: `https://example.com/${id}.jpg`,
    thumbnailUrl: `https://example.com/${id}-thumb.jpg`,
    caption: null,
    locationLabel: null,
    locationLat: null,
    locationLng: null,
    mapsUrl: null,
    likeCount: 0,
    likedByMe: false,
    canDelete: false,
    createdAt,
    ...overrides,
  };
}

function makeComment(id, createdAt, content = "ok", userId = "u1") {
  return {
    id,
    groupId: "g1",
    userId,
    authorName: "Lan",
    authorAvatarUrl: null,
    content,
    createdAt,
    canDelete: false,
  };
}

function makeRoomPayload(overrides = {}) {
  return {
    vietnamDate: "2026-12-25",
    group: {
      id: "g1",
      name: "Phòng test",
      createdBy: "u1",
      visibility: "public",
      coverImageUrl: null,
      hasPassword: false,
      expiresAt: "2026-12-26T00:00:00.000Z",
      meetingLat: null,
      meetingLng: null,
      meetingLabel: null,
      createdAt: "2026-12-25T00:00:00.000Z",
      updatedAt: "2026-12-25T00:00:00.000Z",
    },
    myRole: "member",
    isMember: true,
    isOwner: false,
    isAuthenticated: true,
    viewerId: "u-me",
    isExpired: false,
    memberCount: 2,
    activeInviteToken: null,
    photos: [],
    comments: [],
    photosNextCursor: null,
    photosHasMore: false,
    totalPhotoCount: 0,
    commentsNextCursor: null,
    commentsHasMore: false,
    totalCommentCount: 0,
    ...overrides,
  };
}

describe("client/room-hub-state realtime & pagination", () => {
  it("deduplicates photos and comments across API and Realtime updates", () => {
    const p1 = makePhoto("p1", "2026-12-25T10:00:00.000Z");
    const c1 = makeComment("c1", "2026-12-25T10:01:00.000Z", "Xin chào");
    let state = createInitialRoomHubState(
      makeRoomPayload({ photos: [p1], totalPhotoCount: 1, comments: [c1], totalCommentCount: 1 }),
    );

    state = roomHubReducer(state, { type: "photo_uploaded", photo: p1 });
    state = roomHubReducer(state, { type: "comment_added", comment: c1 });
    assert.equal(state.data.photos.length, 1);
    assert.equal(state.totalPhotoCount, 1);
    assert.equal(state.data.comments.length, 1);
    assert.equal(state.totalCommentCount, 1);

    const unique = mergeUniqueById([p1], [p1, makePhoto("p2", "2026-12-25T09:00:00.000Z")], (p) => p.id);
    assert.equal(unique.length, 2);
    const prepended = prependUniqueById([c1, makeComment("c0", "2026-12-25T09:59:00.000Z")], [c1], (c) => c.id);
    assert.deepEqual(prepended.map((c) => c.id), ["c0", "c1"]);
  });

  it("handles overlap merge, tie timestamps, and >1 page offline gap resets", () => {
    const tieTs = "2026-12-25T10:00:00.000Z";
    const prev = [
      makePhoto("p3", tieTs),
      makePhoto("p2", tieTs),
      makePhoto("p1", "2026-12-25T09:00:00.000Z"),
    ];
    // Refresh sees p4 (new), p3 (still alive), p2 was soft-deleted
    const overlap = mergeLatestPhotosPage({
      prev,
      prevNextCursor: "cursor-old",
      prevHasMore: true,
      incoming: [makePhoto("p4", "2026-12-25T11:00:00.000Z"), makePhoto("p3", tieTs)],
      incomingNextCursor: "cursor-new",
      incomingHasMore: true,
    });
    assert.equal(overlap.resetFromGap, false);
    assert.deepEqual(overlap.photos.map((p) => p.id), ["p4", "p3", "p2", "p1"]);
    assert.equal(overlap.nextCursor, "cursor-old");

    // Offline gap >1 page (no overlap, incomingHasMore: true)
    const gap = mergeLatestPhotosPage({
      prev,
      prevNextCursor: "cursor-old",
      prevHasMore: true,
      incoming: [makePhoto("p9", "2026-12-25T15:00:00.000Z")],
      incomingNextCursor: "cursor-fresh",
      incomingHasMore: true,
    });
    assert.equal(gap.resetFromGap, true);
    assert.deepEqual(gap.photos.map((p) => p.id), ["p9"]);
    assert.equal(gap.nextCursor, "cursor-fresh");

    const commentMerge = mergeLatestCommentsPage({
      prev: [makeComment("c1", "2026-12-25T09:00:00.000Z"), makeComment("c2", "2026-12-25T10:00:00.000Z")],
      prevNextCursor: "c-cursor-old",
      prevHasMore: true,
      incoming: [makeComment("c2", "2026-12-25T10:00:00.000Z"), makeComment("c3", "2026-12-25T11:00:00.000Z")],
      incomingNextCursor: "c-cursor-new",
      incomingHasMore: true,
    });
    assert.equal(commentMerge.resetFromGap, false);
    assert.deepEqual(commentMerge.comments.map((c) => c.id), ["c1", "c2", "c3"]);
  });

  it("pins Lightbox activePhotoId on prepend and clears it on deletion", () => {
    const p1 = makePhoto("p1", "2026-12-25T10:00:00.000Z");
    const p2 = makePhoto("p2", "2026-12-25T11:00:00.000Z");
    let state = createInitialRoomHubState(makeRoomPayload({ photos: [p1], totalPhotoCount: 1 }));
    state = roomHubReducer(state, { type: "set_active_photo_id", photoId: "p1" });

    state = roomHubReducer(state, { type: "photo_uploaded", photo: p2 });
    assert.equal(state.activePhotoId, "p1");
    assert.equal(state.data.photos[0].id, "p2");

    state = roomHubReducer(state, { type: "photo_deleted", photoId: "p1" });
    assert.equal(state.activePhotoId, null);
    assert.equal(state.totalPhotoCount, 1);
  });

  it("supports optimistic like rollback, broadcast events, and expired 24h member interaction", () => {
    const p1 = makePhoto("p1", "2026-12-25T10:00:00.000Z", { likeCount: 2, likedByMe: false });
    let state = createInitialRoomHubState(
      makeRoomPayload({ isExpired: true, photos: [p1], totalPhotoCount: 1 }),
    );

    state = roomHubReducer(state, { type: "photo_like_optimistic", photoId: "p1" });
    assert.equal(state.data.photos[0].likedByMe, true);
    assert.equal(state.data.photos[0].likeCount, 3);

    state = roomHubReducer(state, {
      type: "photo_like_rollback",
      photoId: "p1",
      prevLiked: false,
      prevCount: 2,
    });
    assert.equal(state.data.photos[0].likedByMe, false);
    assert.equal(state.data.photos[0].likeCount, 2);

    const likeBc = applyBroadcastEvent(
      { kind: "photo_like_changed", photoId: "p1", likeCount: 5 },
      "u-me",
    );
    state = roomHubReducer(state, likeBc.action);
    assert.equal(state.data.photos[0].likeCount, 5);

    const kickSelf = applyBroadcastEvent({ kind: "member_removed", userId: "u-me" }, "u-me");
    assert.equal(kickSelf.action.type, "removed_from_room");
    assert.equal(kickSelf.shouldRefreshRouter, true);

    const kickOther = applyBroadcastEvent({ kind: "member_removed", userId: "u-other" }, "u-me");
    assert.equal(kickOther.action, null);
    assert.equal(kickOther.shouldRefreshRoom, true);

    const delRoom = applyBroadcastEvent({ kind: "room_deleted" }, "u-me");
    state = roomHubReducer(state, delRoom.action);
    assert.equal(state.roomDeleted, true);

    const transfer = applyBroadcastEvent(
      { kind: "owner_transferred", newOwnerUserId: "u2" },
      "u-me",
    );
    assert.equal(transfer.shouldRefreshRoom, true);
    assert.equal(transfer.shouldRefreshRouter, true);
  });
});

describe("domain/timezone smart timestamp", () => {
  it("formats same day, yesterday, same year, and cross year in Asia/Ho_Chi_Minh", () => {
    const ref = new Date("2026-12-25T10:00:00.000Z"); // 17:00 VN
    assert.match(formatVietnamSmartTimestamp("2026-12-25T07:25:00.000Z", ref), /14:25/);
    assert.match(formatVietnamSmartTimestamp("2026-12-24T07:25:00.000Z", ref), /^Hôm qua · /);
    assert.match(formatVietnamSmartTimestamp("2026-12-20T07:25:00.000Z", ref), /^20\/12 · /);
    assert.match(formatVietnamSmartTimestamp("2025-12-24T07:25:00.000Z", ref), /^24\/12\/2025 · /);
  });
});

describe("redis/versioned-envelope", () => {
  it("hits on matching version, misses on version bump, and skips stale writes", async () => {
    assert.equal(parseNamespaceVersion("42"), 42);
    assert.equal(parseNamespaceVersion("bad"), 0);

    const hit = unwrapVersionedEnvelope(3, { version: 3, page: { items: [1], hasMore: false } });
    assert.deepEqual(hit.value, { items: [1], hasMore: false });
    assert.equal(hit.version, 3);

    const miss = unwrapVersionedEnvelope(4, { version: 3, page: { items: [1], hasMore: false } });
    assert.equal(miss.value, null);
    assert.equal(miss.version, 4);

    let stored = null;
    const staleWritten = await writeVersionedEnvelopeIfFresh({
      expectedVersion: 3,
      getVersion: async () => 4,
      setJson: async (v) => {
        stored = v;
      },
    });
    assert.equal(staleWritten, false);
    assert.equal(stored, null);

    const freshWritten = await writeVersionedEnvelopeIfFresh({
      expectedVersion: 4,
      getVersion: async () => 4,
      setJson: async (v) => {
        stored = v;
      },
    });
    assert.equal(freshWritten, true);
    assert.equal(stored, 4);

    const errorHandled = await writeVersionedEnvelopeIfFresh({
      expectedVersion: 4,
      getVersion: async () => {
        throw new Error("Redis down");
      },
      setJson: async () => {},
    });
    assert.equal(errorHandled, false);
  });
});


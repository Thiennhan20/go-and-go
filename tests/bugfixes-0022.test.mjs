import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { normalizeGroupRealtimeHandlers } from "../src/lib/client/realtime-handlers.ts";
import {
  applyBroadcastEvent,
  createInitialRoomHubState,
  mergeLatestCommentsPage,
  mergeLatestPhotosPage,
  roomHubReducer,
} from "../src/lib/client/room-hub-state.ts";
import {
  buildGoogleMapsPlaceUrl,
  isValidLatLng,
} from "../src/lib/domain/places-categories.ts";
import { classifySeasonalCronOutcome } from "../src/lib/seasonal/cron-outcome.ts";
import { processR2CleanupQueueWithDeps } from "../src/lib/storage/r2-cleanup-core.ts";
import { createR2HealthChecker } from "../src/lib/storage/r2-health-core.ts";

const ROOT = path.resolve(import.meta.dirname, "..");

function makePhoto(id, createdAt, uploadedBy = "u-other", overrides = {}) {
  return {
    id,
    groupId: "g1",
    uploadedBy,
    uploadedByName: "Bạn",
    uploadedByAvatarUrl: null,
    caption: null,
    locationLabel: null,
    locationLat: null,
    locationLng: null,
    googleMapsUrl: null,
    mimeType: "image/jpeg",
    sizeBytes: 1234,
    width: 100,
    height: 100,
    createdAt,
    signedUrl: `https://example.com/${id}.jpg`,
    thumbnailUrl: `https://example.com/${id}-t.jpg`,
    canDelete: false,
    likeCount: 0,
    likedByMe: false,
    ...overrides,
  };
}

function makeComment(id, createdAt, userId = "u-other", overrides = {}) {
  return {
    id,
    groupId: "g1",
    userId,
    authorName: "Bạn",
    authorAvatarUrl: null,
    content: `msg-${id}`,
    createdAt,
    canDelete: false,
    ...overrides,
  };
}

function makeRoomPayload(overrides = {}) {
  return {
    vietnamDate: "2026-12-28",
    group: {
      id: "g1",
      name: "Phòng test",
      createdBy: "u-owner",
      visibility: "public",
      coverImageUrl: null,
      hasPassword: false,
      expiresAt: "2026-12-29T00:00:00.000Z",
      meetingLat: 10.7769,
      meetingLng: 106.7009,
      meetingLabel: "Quận 1",
      createdAt: "2026-12-28T00:00:00.000Z",
      updatedAt: "2026-12-28T00:00:00.000Z",
    },
    myRole: "member",
    isMember: true,
    isOwner: false,
    isAuthenticated: true,
    viewerId: "u-me",
    isExpired: false,
    memberCount: 3,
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

function createQueueClient(rows, options = {}) {
  const match = (row, state) => {
    for (const [k, v] of state.eq) if (row[k] !== v) return false;
    for (const [k, arr] of state.in) if (!arr.includes(row[k])) return false;
    for (const [k, v] of state.lt) if (!(String(row[k] ?? "") < String(v))) return false;
    for (const [k, v] of state.lte) if (!(String(row[k] ?? "") <= String(v))) return false;
    return true;
  };

  return {
    rpc: async (fn, args) => {
      if (options.missingRpc) {
        return { data: null, error: { code: "PGRST202", message: "function not found" } };
      }
      if (fn === "rpc_claim_r2_cleanup_jobs") {
        const limit = args.p_batch_size ?? 40;
        const nowIso = new Date().toISOString();
        const staleIso = new Date(Date.now() - (args.p_stale_minutes ?? 5) * 60_000).toISOString();
        for (const r of rows) {
          if (r.status === "processing" && r.updated_at < staleIso) {
            r.status = r.attempts >= r.max_attempts ? "exhausted" : "failed";
            r.next_retry_at = nowIso;
          }
          if ((r.status === "queued" || r.status === "failed") && r.attempts >= r.max_attempts) {
            r.status = "exhausted";
          }
        }
        const picked = rows
          .filter(
            (r) =>
              (r.status === "queued" || r.status === "failed") &&
              r.attempts < r.max_attempts &&
              r.next_retry_at <= nowIso,
          )
          .sort((a, b) => a.next_retry_at.localeCompare(b.next_retry_at))
          .slice(0, limit);
        for (const r of picked) {
          r.status = "processing";
          r.updated_at = nowIso;
        }
        return { data: picked.map((r) => ({ ...r })), error: null };
      }
      if (fn === "rpc_r2_cleanup_queue_counts") {
        const retryable = rows.filter(
          (r) => (r.status === "queued" || r.status === "failed") && r.attempts < r.max_attempts,
        ).length;
        const exhausted = rows.filter(
          (r) =>
            r.status === "exhausted" ||
            ((r.status === "queued" || r.status === "failed") && r.attempts >= r.max_attempts),
        ).length;
        const processing = rows.filter((r) => r.status === "processing").length;
        return {
          data: [
            {
              retryable_count: retryable,
              exhausted_count: exhausted,
              processing_count: processing,
            },
          ],
          error: null,
        };
      }
      return { data: null, error: { code: "PGRST202", message: "unknown rpc" } };
    },
    from: (table) => {
      const state = { action: "select", payload: null, eq: [], in: [], lt: [], lte: [], range: null };
      const exec = async () => {
        if (table !== "r2_cleanup_queue") {
          return { data: [], error: null, count: 0 };
        }
        const matched = rows.filter((r) => match(r, state));
        if (state.action === "update") {
          for (const r of matched) Object.assign(r, state.payload);
          return { data: matched.map((r) => ({ ...r })), error: null };
        }
        let out = matched.map((r) => ({ ...r }));
        if (state.range) {
          out = out.slice(state.range[0], state.range[1] + 1);
        }
        return { data: out, error: null, count: matched.length };
      };
      const b = {
        select() { return b; },
        update(p) { state.action = "update"; state.payload = p; return b; },
        eq(k, v) { state.eq.push([k, v]); return b; },
        in(k, arr) { state.in.push([k, arr]); return b; },
        lt(k, v) { state.lt.push([k, v]); return b; },
        lte(k, v) { state.lte.push([k, v]); return b; },
        order() { return b; },
        limit(n) { state.range = [0, n - 1]; return b; },
        range(f, t) { state.range = [f, t]; return b; },
        then(res, rej) { return exec().then(res, rej); },
      };
      return b;
    },
  };
}

describe("BUG 03: normalizeGroupRealtimeHandlers preserves onRoomSyncEvent", () => {
  it("keeps onRoomSyncEvent across repeated updates for all 9 broadcast event kinds", () => {
    const received = [];
    const onMembersChange = () => {};
    const onRoomSyncEvent = (ev) => received.push(ev.kind);

    const first = normalizeGroupRealtimeHandlers({ onMembersChange, onRoomSyncEvent });
    const afterRerender = normalizeGroupRealtimeHandlers({ onMembersChange, onRoomSyncEvent });
    assert.equal(first.onRoomSyncEvent, onRoomSyncEvent);
    assert.equal(afterRerender.onRoomSyncEvent, onRoomSyncEvent);

    const kinds = [
      { kind: "photo_deleted", photoId: "p1" },
      { kind: "photos_deleted", photoIds: ["p1", "p2"] },
      { kind: "comment_deleted", commentId: "c1" },
      { kind: "comments_deleted", commentIds: ["c1"] },
      { kind: "photo_like_changed", photoId: "p1", likeCount: 4 },
      { kind: "member_removed", userId: "u2" },
      { kind: "owner_transferred", newOwnerUserId: "u2" },
      { kind: "room_deleted" },
      { kind: "room_updated" },
    ];
    for (const ev of kinds) {
      afterRerender.onRoomSyncEvent(ev);
      const outcome = applyBroadcastEvent(ev, "u-me");
      assert.ok(outcome !== null);
    }
    assert.equal(received.length, 9);

    const fnNormalized = normalizeGroupRealtimeHandlers(onMembersChange);
    assert.equal(fnNormalized.onMembersChange, onMembersChange);
    assert.equal(fnNormalized.onPhotosChange, onMembersChange);
    assert.equal(fnNormalized.onCommentsChange, onMembersChange);
    assert.equal(fnNormalized.onRoomSyncEvent, undefined);
  });
});

describe("BUG 04: deleted items never resurrect on full refresh (hasMore=false)", () => {
  it("removes oldest deleted photo when server returns 1 of 2 with hasMore=false", () => {
    const pNew = makePhoto("p2", "2026-12-28T11:00:00.000Z");
    const pOld = makePhoto("p1", "2026-12-28T10:00:00.000Z");
    const merged = mergeLatestPhotosPage({
      prev: [pNew, pOld],
      prevNextCursor: null,
      prevHasMore: false,
      incoming: [pNew],
      incomingNextCursor: null,
      incomingHasMore: false,
    });
    assert.deepEqual(merged.photos.map((p) => p.id), ["p2"]);
    assert.equal(merged.hasMore, false);
    assert.equal(merged.nextCursor, null);
  });

  it("removes oldest deleted comment and handles deleting all items cleanly", () => {
    const cOld = makeComment("c1", "2026-12-28T10:00:00.000Z");
    const cNew = makeComment("c2", "2026-12-28T11:00:00.000Z");
    const mergedOne = mergeLatestCommentsPage({
      prev: [cOld, cNew],
      prevNextCursor: "cur-1",
      prevHasMore: true,
      incoming: [cNew],
      incomingNextCursor: null,
      incomingHasMore: false,
    });
    assert.deepEqual(mergedOne.comments.map((c) => c.id), ["c2"]);
    assert.equal(mergedOne.hasMore, false);
    assert.equal(mergedOne.nextCursor, null);

    const mergedEmpty = mergeLatestPhotosPage({
      prev: [makePhoto("p1", "2026-12-28T10:00:00.000Z")],
      prevNextCursor: null,
      prevHasMore: false,
      incoming: [],
      incomingNextCursor: null,
      incomingHasMore: false,
    });
    assert.deepEqual(mergedEmpty.photos, []);
  });

  it("closes Lightbox when active photo is removed and ignores duplicate delete events", () => {
    const p1 = makePhoto("p1", "2026-12-28T10:00:00.000Z");
    const p2 = makePhoto("p2", "2026-12-28T11:00:00.000Z");
    let state = createInitialRoomHubState(
      makeRoomPayload({ photos: [p2, p1], totalPhotoCount: 2 }),
    );
    state = roomHubReducer(state, { type: "set_active_photo_id", photoId: "p1" });
    state = roomHubReducer(state, { type: "photo_deleted", photoId: "p1" });
    assert.equal(state.activePhotoId, null);
    assert.equal(state.totalPhotoCount, 1);

    // Duplicate delete broadcast must not decrement again
    state = roomHubReducer(state, { type: "photo_deleted", photoId: "p1" });
    assert.equal(state.totalPhotoCount, 1);
  });
});

describe("BUG 05: accurate totalPhotoCount and totalCommentCount", () => {
  it("counts 100 + 3 photos = 103 and 100 + 3 comments = 103 (with and without server totalCount)", () => {
    const basePhoto = makePhoto("p0", "2026-12-28T10:00:00.000Z");
    const newPhotos = [
      makePhoto("p3", "2026-12-28T10:03:00.000Z"),
      makePhoto("p2", "2026-12-28T10:02:00.000Z"),
      makePhoto("p1", "2026-12-28T10:01:00.000Z"),
      basePhoto,
    ];
    let state = createInitialRoomHubState(
      makeRoomPayload({
        photos: [basePhoto],
        photosHasMore: true,
        photosNextCursor: "cur-p",
        totalPhotoCount: 100,
      }),
    );

    // Fallback path (no server totalCount): distinct new items = 3 => 103
    const stateFallback = roomHubReducer(state, {
      type: "apply_photos_refresh",
      items: newPhotos,
      nextCursor: "cur-p2",
      hasMore: true,
      viewerId: "u-me",
      noticeId: 1,
    });
    assert.equal(stateFallback.totalPhotoCount, 103);

    // Server authoritative totalCount path
    const stateServer = roomHubReducer(state, {
      type: "apply_photos_refresh",
      items: newPhotos,
      nextCursor: "cur-p2",
      hasMore: true,
      totalCount: 103,
      viewerId: "u-me",
      noticeId: 2,
    });
    assert.equal(stateServer.totalPhotoCount, 103);

    const baseComment = makeComment("c0", "2026-12-28T10:00:00.000Z");
    const newComments = [
      baseComment,
      makeComment("c1", "2026-12-28T10:01:00.000Z"),
      makeComment("c2", "2026-12-28T10:02:00.000Z"),
      makeComment("c3", "2026-12-28T10:03:00.000Z"),
    ];
    state = createInitialRoomHubState(
      makeRoomPayload({
        comments: [baseComment],
        commentsHasMore: true,
        commentsNextCursor: "cur-c",
        totalCommentCount: 100,
      }),
    );
    const cFallback = roomHubReducer(state, {
      type: "apply_comments_refresh",
      items: newComments,
      nextCursor: "cur-c2",
      hasMore: true,
      viewerId: "u-me",
      noticeId: 3,
    });
    assert.equal(cFallback.totalCommentCount, 103);

    const cServer = roomHubReducer(state, {
      type: "apply_comments_refresh",
      items: newComments,
      nextCursor: "cur-c2",
      hasMore: true,
      totalCount: 103,
      viewerId: "u-me",
      noticeId: 4,
    });
    assert.equal(cServer.totalCommentCount, 103);
  });
});

describe("BUG 06: recomputes canDelete across page 2+ after owner transfer", () => {
  it("strips canDelete on others' items when owner is demoted while keeping own items deletable", () => {
    const pFresh = makePhoto("p3", "2026-12-28T12:00:00.000Z", "u-other", { canDelete: true });
    const pOldOther = makePhoto("p2", "2026-12-28T11:00:00.000Z", "u-other", { canDelete: true });
    const pOldMine = makePhoto("p1", "2026-12-28T10:00:00.000Z", "u-me", { canDelete: true });

    const demoted = mergeLatestPhotosPage({
      prev: [pFresh, pOldOther, pOldMine],
      prevNextCursor: "cur-p",
      prevHasMore: true,
      incoming: [{ ...pFresh, canDelete: false }],
      incomingNextCursor: "cur-p-fresh",
      incomingHasMore: true,
      viewerId: "u-me",
      isOwner: false,
    });
    const oldOtherAfter = demoted.photos.find((p) => p.id === "p2");
    const oldMineAfter = demoted.photos.find((p) => p.id === "p1");
    assert.equal(oldOtherAfter.canDelete, false);
    assert.equal(oldMineAfter.canDelete, true);

    const cFresh = makeComment("c3", "2026-12-28T12:00:00.000Z", "u-other", { canDelete: true });
    const cOldOther = makeComment("c2", "2026-12-28T11:00:00.000Z", "u-other", { canDelete: true });
    const cOldMine = makeComment("c1", "2026-12-28T10:00:00.000Z", "u-me", { canDelete: true });

    const demotedComments = mergeLatestCommentsPage({
      prev: [cOldMine, cOldOther, cFresh],
      prevNextCursor: "cur-c",
      prevHasMore: true,
      incoming: [{ ...cFresh, canDelete: false }],
      incomingNextCursor: "cur-c-fresh",
      incomingHasMore: true,
      viewerId: "u-me",
      isOwner: false,
    });
    assert.equal(demotedComments.comments.find((c) => c.id === "c2").canDelete, false);
    assert.equal(demotedComments.comments.find((c) => c.id === "c1").canDelete, true);
  });
});

describe("BUG 07: R2 cleanup queue never starved by exhausted rows", () => {
  it("claims and processes valid job behind 50 exhausted jobs and marks exhausted accurately", async () => {
    const pastIso = new Date(Date.now() - 60_000).toISOString();
    const rows = Array.from({ length: 50 }, (_, i) => ({
      id: `dead-${i}`,
      object_key: `posts/g1/dead-${i}.jpg`,
      status: "failed",
      attempts: 6,
      max_attempts: 6,
      next_retry_at: pastIso,
      updated_at: pastIso,
    }));
    rows.push({
      id: "alive-1",
      object_key: "posts/g1/alive-1.jpg",
      status: "queued",
      attempts: 0,
      max_attempts: 6,
      next_retry_at: new Date(Date.now() - 1_000).toISOString(),
      updated_at: pastIso,
    });

    const deleted = [];
    const client = createQueueClient(rows);
    const res = await processR2CleanupQueueWithDeps(
      client,
      async (keys) => {
        deleted.push(...keys);
        return { succeeded: keys, failed: [] };
      },
      { batchSize: 40 },
    );

    assert.deepEqual(deleted, ["posts/g1/alive-1.jpg"]);
    assert.equal(res.completed, 1);
    assert.equal(res.exhaustedCount, 50);
    assert.equal(res.remainingEstimate, 0);
    assert.equal(res.status, "partial");

    // Cron outcome must also classify queueExhausted > 0 as partial (never silent ok)
    assert.equal(
      classifySeasonalCronOutcome({
        prepared: [],
        failed: [],
        r2Cleanup: { queueExhausted: res.exhaustedCount },
      }),
      "partial",
    );
  });

  it("transitions a failing job to 'exhausted' when attempts hit max_attempts", async () => {
    const pastIso = new Date(Date.now() - 60_000).toISOString();
    const rows = [
      {
        id: "last-try",
        object_key: "posts/g1/last-try.jpg",
        status: "failed",
        attempts: 5,
        max_attempts: 6,
        next_retry_at: pastIso,
        updated_at: pastIso,
      },
    ];
    const client = createQueueClient(rows);
    const res = await processR2CleanupQueueWithDeps(client, async (keys) => ({
      succeeded: [],
      failed: keys.map((key) => ({ key, error: "R2 unavailable" })),
    }));
    assert.equal(res.failed, 1);
    assert.equal(rows[0].status, "exhausted");
    assert.equal(rows[0].attempts, 6);
    assert.equal(res.exhaustedCount, 1);
  });
});

describe("BUG 10: R2 bucket health probe with short cache and status mapping", () => {
  it("returns unconfigured, ok, degraded, error and caches within TTL", async () => {
    const checker = createR2HealthChecker();
    assert.equal(
      await checker({ cacheKey: null, probe: async () => 200 }),
      "unconfigured",
    );

    let calls = 0;
    const ok1 = await checker({
      cacheKey: "acct:key:bucket",
      nowMs: 1_000,
      cacheTtlMs: 60_000,
      probe: async () => {
        calls += 1;
        return 200;
      },
    });
    const ok2 = await checker({
      cacheKey: "acct:key:bucket",
      nowMs: 30_000,
      cacheTtlMs: 60_000,
      probe: async () => {
        calls += 1;
        return 500;
      },
    });
    assert.equal(ok1, "ok");
    assert.equal(ok2, "ok");
    assert.equal(calls, 1);

    assert.equal(
      await checker({
        cacheKey: "acct:key:bucket",
        nowMs: 65_000,
        cacheTtlMs: 60_000,
        probe: async () => 503,
      }),
      "degraded",
    );
    assert.equal(
      await checker({
        cacheKey: "acct:key:bucket",
        nowMs: 130_000,
        cacheTtlMs: 60_000,
        probe: async () => 403,
      }),
      "error",
    );
    assert.equal(
      await checker({
        cacheKey: "acct:key:bucket",
        nowMs: 200_000,
        cacheTtlMs: 60_000,
        probe: async () => {
          throw new Error("timeout");
        },
      }),
      "error",
    );
  });
});

describe("BUG 11: Google Maps URL prioritizes valid coordinates", () => {
  it("validates lat/lng ranges and prefers coordinates over misleading place name", () => {
    assert.equal(isValidLatLng(10.7769, 106.7009), true);
    assert.equal(isValidLatLng(91, 106.7), false);
    assert.equal(isValidLatLng(10.7, 181), false);
    assert.equal(isValidLatLng(Number.NaN, 106.7), false);

    assert.equal(
      buildGoogleMapsPlaceUrl({
        name: "Tên quán khác địa chỉ",
        address: "Quận 1",
        lat: 10.7769,
        lng: 106.7009,
      }),
      "https://www.google.com/maps/search/?api=1&query=10.7769,106.7009",
    );

    assert.equal(
      buildGoogleMapsPlaceUrl({
        name: "Bún bò Cô Ba",
        address: "25 Lê Lợi",
        lat: null,
        lng: null,
      }),
      `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent("Bún bò Cô Ba, 25 Lê Lợi")}`,
    );

    assert.equal(
      buildGoogleMapsPlaceUrl({
        name: "Quán A",
        lat: 999,
        lng: 106,
      }),
      `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent("Quán A")}`,
    );
  });
});

describe("Migration 0022 SQL contract checks", () => {
  it("declares all required RPCs, constraints, and indexes", () => {
    const sql = fs.readFileSync(
      path.join(ROOT, "supabase/migrations/0022_transactional_integrity_invites_and_r2_outbox.sql"),
      "utf8",
    );
    for (const token of [
      "hard_deleting_at",
      "rpc_claim_r2_cleanup_jobs",
      "for update skip locked",
      "exhausted",
      "idx_group_invites_one_active_per_group",
      "rpc_rotate_group_invite",
      "rpc_hard_delete_admin_rooms",
      "rpc_hard_delete_admin_photos",
      "rpc_begin_user_hard_delete",
      "rpc_restore_admin_user",
      "USER_HAS_ACTIVE_ROOMS",
      "USER_HARD_DELETE_IN_PROGRESS",
    ]) {
      assert.ok(sql.includes(token), `Missing 0022 SQL token: ${token}`);
    }
  });
});


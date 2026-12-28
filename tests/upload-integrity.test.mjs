import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  detectImageMime,
  ImageValidationError,
  sanitizeAndCompressImage,
} from "../src/lib/domain/image-sanitizer.ts";
import {
  collectPaginatedQuery,
  computeRetryDelayMs,
  enqueueR2CleanupKeysWithDeps,
  findStillReferencedR2Keys,
  processR2CleanupQueueWithDeps,
  sweepExpiredPendingPhotoUploadsWithDeps,
} from "../src/lib/storage/r2-cleanup-core.ts";

function buildMinimalJpegWithExif() {
  // SOI + APP1 (EXIF dummy) + SOF0 (16x12) + SOS + minimal scan + EOI
  return Buffer.from([
    0xff, 0xd8, // SOI
    0xff, 0xe1, 0x00, 0x0a, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 0x11, 0x22, // APP1 EXIF
    0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x0c, 0x00, 0x10, 0x01, 0x01, 0x11, 0x00, // SOF0 16x12
    0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, // SOS
    0xaa, 0xbb,
    0xff, 0xd9, // EOI
  ]);
}

function buildMinimalPngHeader() {
  return Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  ]);
}

function buildMinimalWebpHeader() {
  return Buffer.from("RIFF\x24\x00\x00\x00WEBPVP8 ", "binary");
}

function createFakeAdminClient(tables, options = {}) {
  const ops = [];

  const makeQuery = (table) => {
    const state = {
      table,
      action: "select",
      payload: null,
      filters: [],
      inFilters: [],
      ltFilters: [],
      lteFilters: [],
      orderBy: null,
      limitVal: null,
    };

    const matchRow = (row) => {
      for (const [k, v] of state.filters) {
        if (row[k] !== v) return false;
      }
      for (const [k, arr] of state.inFilters) {
        if (!arr.includes(row[k])) return false;
      }
      for (const [k, v] of state.ltFilters) {
        if (!(String(row[k] ?? "") < String(v))) return false;
      }
      for (const [k, v] of state.lteFilters) {
        if (!(String(row[k] ?? "") <= String(v))) return false;
      }
      return true;
    };

    const execute = async () => {
      if (options.errorOnTable?.[table]) {
        return { data: null, error: options.errorOnTable[table], count: null };
      }
      const rows = (tables[table] ??= []);

      if (state.action === "upsert") {
        const items = Array.isArray(state.payload) ? state.payload : [state.payload];
        const conflictKey = state.onConflict;
        for (const item of items) {
          const existingIdx = conflictKey
            ? rows.findIndex((r) => r[conflictKey] === item[conflictKey])
            : -1;
          if (existingIdx >= 0) {
            if (!state.ignoreDuplicates) {
              rows[existingIdx] = { ...rows[existingIdx], ...item };
            }
          } else {
            rows.push({ id: `row-${rows.length + 1}`, attempts: 0, max_attempts: 6, ...item });
          }
        }
        ops.push({ table, action: "upsert", count: items.length });
        return { data: items, error: null };
      }

      const matched = rows.filter(matchRow);

      if (state.action === "update") {
        for (const row of matched) {
          Object.assign(row, state.payload);
        }
        ops.push({ table, action: "update", count: matched.length, payload: state.payload });
        return { data: matched.map((r) => ({ ...r })), error: null };
      }

      let out = matched.map((r) => ({ ...r }));
      if (state.orderBy) {
        const { col, asc } = state.orderBy;
        out.sort((a, b) =>
          String(a[col] ?? "").localeCompare(String(b[col] ?? "")) * (asc ? 1 : -1),
        );
      }
      if (state.rangeVal) {
        out = out.slice(state.rangeVal[0], state.rangeVal[1] + 1);
      } else if (typeof state.limitVal === "number") {
        out = out.slice(0, state.limitVal);
      }
      return {
        data: state.head ? null : out,
        error: null,
        count: matched.length,
      };
    };

    const builder = {
      select(_cols, opts) {
        if (opts?.head) state.head = true;
        return builder;
      },
      upsert(payload, opts) {
        state.action = "upsert";
        state.payload = payload;
        state.onConflict = opts?.onConflict;
        state.ignoreDuplicates = opts?.ignoreDuplicates;
        return builder;
      },
      update(payload) {
        state.action = "update";
        state.payload = payload;
        return builder;
      },
      eq(col, val) {
        state.filters.push([col, val]);
        return builder;
      },
      in(col, vals) {
        state.inFilters.push([col, vals]);
        return builder;
      },
      lt(col, val) {
        state.ltFilters.push([col, val]);
        return builder;
      },
      lte(col, val) {
        state.lteFilters.push([col, val]);
        return builder;
      },
      order(col, opts) {
        state.orderBy = { col, asc: opts?.ascending !== false };
        return builder;
      },
      limit(n) {
        state.limitVal = n;
        return builder;
      },
      range(from, to) {
        state.rangeVal = [from, to];
        return builder;
      },
      then(resolve, reject) {
        return execute().then(resolve, reject);
      },
    };
    return builder;
  };

  return {
    client: { from: (table) => makeQuery(table) },
    ops,
  };
}

describe("domain/image-sanitizer", () => {
  it("detects valid JPEG/PNG/WebP magic bytes and rejects disguised files", () => {
    assert.equal(detectImageMime(buildMinimalJpegWithExif()), "image/jpeg");
    assert.equal(detectImageMime(buildMinimalPngHeader()), "image/png");
    assert.equal(detectImageMime(buildMinimalWebpHeader()), "image/webp");
    assert.equal(detectImageMime(Buffer.from("<svg><script>alert(1)</script></svg>")), null);
    assert.equal(detectImageMime(Buffer.from("<!doctype html><html></html>")), null);
    assert.equal(detectImageMime(Buffer.alloc(0)), null);
  });

  it("strips APP1 EXIF segment from JPEG while preserving dimensions", async () => {
    const raw = buildMinimalJpegWithExif();
    const result = await sanitizeAndCompressImage(raw);
    assert.equal(result.mimeType, "image/jpeg");
    assert.equal(result.width, 16);
    assert.equal(result.height, 12);
    assert.equal(result.buffer.includes(Buffer.from("Exif")), false);
  });

  it("throws ImageValidationError on empty or forged payload", async () => {
    await assert.rejects(() => sanitizeAndCompressImage(Buffer.alloc(0)), ImageValidationError);
    await assert.rejects(
      () => sanitizeAndCompressImage(Buffer.from("<html>not an image</html>")),
      ImageValidationError,
    );
  });
});

describe("storage/r2-cleanup-core", () => {
  it("computes exponential backoff bounded by 24h cap", () => {
    assert.equal(computeRetryDelayMs(1), 5 * 60_000);
    assert.equal(computeRetryDelayMs(2), 10 * 60_000);
    assert.equal(computeRetryDelayMs(3), 20 * 60_000);
    assert.equal(computeRetryDelayMs(9), 256 * 5 * 60_000);
    assert.equal(computeRetryDelayMs(20), computeRetryDelayMs(9));
    assert.ok(computeRetryDelayMs(20) <= 24 * 60 * 60_000);
  });

  it("collectPaginatedQuery collects all 1,250 rows across multiple pages without truncation", async () => {
    const source = Array.from({ length: 1250 }, (_, i) => ({ id: i }));
    const fetched = await collectPaginatedQuery(async (from, to) => ({
      data: source.slice(from, to + 1),
      error: null,
    }), 500);
    assert.equal(fetched.length, 1250);
    assert.equal(fetched[0].id, 0);
    assert.equal(fetched[1249].id, 1249);
  });

  it("findStillReferencedR2Keys detects references across photos, thumbs, covers, avatars, and seasonal banners", async () => {
    const { client } = createFakeAdminClient({
      lunch_photos: [
        { storage_path: "posts/g1/keep.jpg", thumbnail_storage_path: "thumbs/g1/keep.jpg" },
      ],
      groups: [{ cover_storage_path: "covers/g1/keep.jpg" }],
      profiles: [{ avatar_key: "avatars/u1/active.jpg", default_avatar_key: "avatars/u1/default.jpg" }],
      seasonal_revisions: [{ banner_r2_key: "seasonal/e1/banner.jpg" }],
    });

    const refs = await findStillReferencedR2Keys(client, [
      "posts/g1/keep.jpg",
      "posts/g1/orphan.jpg",
      "thumbs/g1/keep.jpg",
      "covers/g1/keep.jpg",
      "avatars/u1/active.jpg",
      "avatars/u1/default.jpg",
      "seasonal/e1/banner.jpg",
      "seasonal/e1/orphan.jpg",
    ]);

    assert.equal(refs.has("posts/g1/keep.jpg"), true);
    assert.equal(refs.has("thumbs/g1/keep.jpg"), true);
    assert.equal(refs.has("covers/g1/keep.jpg"), true);
    assert.equal(refs.has("avatars/u1/active.jpg"), true);
    assert.equal(refs.has("avatars/u1/default.jpg"), true);
    assert.equal(refs.has("seasonal/e1/banner.jpg"), true);
    assert.equal(refs.has("posts/g1/orphan.jpg"), false);
    assert.equal(refs.has("seasonal/e1/orphan.jpg"), false);
  });

  it("enqueueR2CleanupKeysWithDeps deduplicates keys and falls back cleanly when queue table is missing (42P01)", async () => {
    const tables = { r2_cleanup_queue: [] };
    const { client } = createFakeAdminClient(tables);
    const res = await enqueueR2CleanupKeysWithDeps(
      client,
      ["posts/g1/a.jpg", "posts/g1/a.jpg", "posts/g1/b.jpg", ""],
      async () => ({ succeeded: [], failed: [] }),
      "test",
    );
    assert.equal(res.mode, "queue");
    assert.equal(res.queuedCount, 2);
    assert.equal(tables.r2_cleanup_queue.length, 2);

    const deletedCalls = [];
    const fallback = createFakeAdminClient(
      { lunch_photos: [{ storage_path: "posts/g1/keep.jpg" }] },
      { errorOnTable: { r2_cleanup_queue: { code: "42P01", message: "relation does not exist" } } },
    );
    const fbRes = await enqueueR2CleanupKeysWithDeps(
      fallback.client,
      ["posts/g1/keep.jpg", "posts/g1/drop.jpg"],
      async (keys) => {
        deletedCalls.push(...keys);
        return { succeeded: keys, failed: [] };
      },
      "fallback_test",
    );
    assert.equal(fbRes.mode, "direct_fallback");
    assert.equal(fbRes.skippedCount, 1);
    assert.equal(fbRes.queuedCount, 1);
    assert.deepEqual(deletedCalls, ["posts/g1/drop.jpg"]);
  });

  it("processR2CleanupQueueWithDeps skips referenced keys, deletes orphans, and records partial retry on R2 error", async () => {
    const pastIso = new Date(Date.now() - 60_000).toISOString();
    const tables = {
      lunch_photos: [{ storage_path: "posts/g1/still-used.jpg" }],
      r2_cleanup_queue: [
        { id: "q1", object_key: "posts/g1/still-used.jpg", status: "queued", attempts: 0, max_attempts: 6, next_retry_at: pastIso },
        { id: "q2", object_key: "posts/g1/orphan-ok.jpg", status: "queued", attempts: 0, max_attempts: 6, next_retry_at: pastIso },
        { id: "q3", object_key: "posts/g1/orphan-err.jpg", status: "queued", attempts: 0, max_attempts: 6, next_retry_at: pastIso },
      ],
    };
    const { client } = createFakeAdminClient(tables);

    const result = await processR2CleanupQueueWithDeps(client, async (keys) => {
      assert.equal(keys.includes("posts/g1/still-used.jpg"), false);
      return {
        succeeded: keys.filter((k) => k === "posts/g1/orphan-ok.jpg"),
        failed: keys
          .filter((k) => k === "posts/g1/orphan-err.jpg")
          .map((key) => ({ key, error: "R2 timeout" })),
      };
    });

    assert.equal(result.status, "partial");
    assert.equal(result.skippedReferenced, 1);
    assert.equal(result.completed, 1);
    assert.equal(result.failed, 1);
    const q1 = tables.r2_cleanup_queue.find((r) => r.id === "q1");
    const q2 = tables.r2_cleanup_queue.find((r) => r.id === "q2");
    const q3 = tables.r2_cleanup_queue.find((r) => r.id === "q3");
    assert.equal(q1.status, "completed");
    assert.equal(q1.last_error, "skipped_still_referenced");
    assert.equal(q2.status, "completed");
    assert.equal(q3.status, "failed");
    assert.equal(q3.attempts, 1);
  });

  it("sweepExpiredPendingPhotoUploadsWithDeps marks committed uploads safely and queues only orphaned uploads", async () => {
    const expiredIso = new Date(Date.now() - 30 * 60_000).toISOString();
    const tables = {
      pending_photo_uploads: [
        { photo_id: "p-committed", object_key: "posts/g1/c.jpg", thumb_key: "thumbs/g1/c.jpg", status: "pending", expires_at: expiredIso },
        { photo_id: "p-orphan", object_key: "posts/g1/o.jpg", thumb_key: "thumbs/g1/o.jpg", status: "pending", expires_at: expiredIso },
      ],
      lunch_photos: [{ id: "p-committed" }],
      r2_cleanup_queue: [],
    };
    const { client } = createFakeAdminClient(tables);

    const res = await sweepExpiredPendingPhotoUploadsWithDeps(
      client,
      async () => ({ succeeded: [], failed: [] }),
      50,
    );

    assert.equal(res.swept, 1);
    assert.equal(res.queuedKeys, 2);
    assert.equal(tables.pending_photo_uploads[0].status, "committed");
    assert.equal(tables.pending_photo_uploads[1].status, "expired");
    assert.deepEqual(
      tables.r2_cleanup_queue.map((r) => r.object_key).sort(),
      ["posts/g1/o.jpg", "thumbs/g1/o.jpg"],
    );
  });
});

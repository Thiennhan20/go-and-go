import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { classifySeasonalCronOutcome } from "../src/lib/seasonal/cron-outcome.ts";

const ROOT = path.resolve(import.meta.dirname, "..");

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

describe("seasonal/cron-outcome", () => {
  it("classifies healthy and non-infra skipped runs accurately", () => {
    assert.equal(
      classifySeasonalCronOutcome({ checkedCount: 2, prepared: [{ eventId: "1" }], failed: [] }),
      "ok",
    );
    assert.equal(
      classifySeasonalCronOutcome({ skipped: "LOCK_BUSY", prepared: [], failed: [] }),
      "skipped",
    );
  });

  it("fails on infrastructure skips or 100% preparation failure", () => {
    for (const reason of ["GEMINI_NOT_CONFIGURED", "MIGRATION_MISSING", "DB_ERROR"]) {
      assert.equal(
        classifySeasonalCronOutcome({ skipped: reason, prepared: [], failed: [] }),
        "failed",
      );
    }
    assert.equal(
      classifySeasonalCronOutcome({ prepared: [], failed: [{ eventId: "1", error: "boom" }] }),
      "failed",
    );
  });

  it("marks partial when prep mixes success/failure or R2 cleanup reports errors", () => {
    assert.equal(
      classifySeasonalCronOutcome({
        prepared: [{ eventId: "1" }],
        failed: [{ eventId: "2", error: "boom" }],
      }),
      "partial",
    );
    assert.equal(
      classifySeasonalCronOutcome({
        prepared: [],
        failed: [],
        r2Cleanup: { queueFailed: 1 },
      }),
      "partial",
    );
    assert.equal(
      classifySeasonalCronOutcome({
        prepared: [],
        failed: [],
        r2Cleanup: { error: "timeout" },
      }),
      "partial",
    );
  });
});

describe("migration 0021 & data integrity invariants", () => {
  it("contains required DDL safeguards in 0021_data_integrity_realtime_and_admin_rpcs.sql", () => {
    const sql = readRepoFile("supabase/migrations/0021_data_integrity_realtime_and_admin_rpcs.sql");
    for (const token of [
      "deleted_with_user_id",
      "create table if not exists public.pending_photo_uploads",
      "create table if not exists public.r2_cleanup_queue",
      "idx_group_members_single_owner_per_group",
      "create or replace function public.rpc_transfer_room_owner",
      "for update",
      "alter table public.groups replica identity full;",
      "alter table public.group_members replica identity full;",
      "alter table public.lunch_photos replica identity full;",
      "alter table public.photo_likes replica identity full;",
      "alter table public.room_comments replica identity full;",
      "create or replace function public.rpc_admin_dashboard_stats",
      "create or replace function public.rpc_admin_list_rooms",
      "like_count bigint",
      "create or replace function public.rpc_admin_user_counts",
    ]) {
      assert.ok(sql.includes(token), `Missing required DDL token: ${token}`);
    }
  });

  it("keeps soft-delete guards, batch caps, ban preservation, and owner RPC in backend/UI modules", () => {
    const trashSrc = readRepoFile("src/lib/data/admin-rooms-trash.ts");
    assert.ok(trashSrc.includes('.not("deleted_at", "is", null)'));
    assert.ok(trashSrc.includes("enqueueR2CleanupKeys"));
    assert.ok(trashSrc.includes("processR2CleanupQueue"));

    const roomsClientSrc = readRepoFile("src/components/admin/AdminRoomsClient.tsx");
    assert.ok(roomsClientSrc.includes("skippedCount"));
    assert.ok(roomsClientSrc.includes("hasMore"));

    const userLifecycleSrc = readRepoFile("src/lib/data/admin-users-lifecycle.ts");
    assert.ok(userLifecycleSrc.includes("deleted_with_user_id"));
    assert.equal(
      userLifecycleSrc.includes("auth.admin.signOut("),
      false,
      "Should not call invalid auth.admin.signOut(uuid)",
    );

    const modSrc = readRepoFile("src/lib/data/admin-moderation.ts");
    assert.ok(modSrc.includes('.not("deleted_at", "is", null)'));
    assert.ok(modSrc.includes("broadcastRoomSyncEvent"));

    const adminRoomsSrc = readRepoFile("src/lib/data/admin-rooms.ts");
    assert.ok(adminRoomsSrc.includes("rpc_transfer_room_owner"));
    assert.ok(adminRoomsSrc.includes("rpc_admin_list_rooms"));

    const socialPhotosSrc = readRepoFile("src/lib/data/supabase/social-photos.ts");
    assert.ok(socialPhotosSrc.includes("readR2ObjectHeadBytes"));
    assert.ok(socialPhotosSrc.includes("23505"));
    assert.ok(socialPhotosSrc.includes("broadcastRoomSyncEvent"));
  });
});


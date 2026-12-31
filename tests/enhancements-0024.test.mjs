import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  ADMIN_ACTION_LABELS,
  ADMIN_TARGET_TYPE_LABELS,
} from "../src/lib/admin/action-labels.ts";
import {
  IMAGE_ONLY_ACCEPT,
  isLikelyImageFile,
} from "../src/lib/client/media-file-core.ts";
import { groupItemsByVietnamDay } from "../src/lib/domain/photo-day-groups.ts";
import {
  normalizeReportDetails,
  REPORT_REASON_LABELS,
  REPORT_REASONS,
  REPORT_STATUS_LABELS,
} from "../src/lib/domain/reports.ts";

describe("domain/photo-day-groups", () => {
  it("groups items by Vietnam day with Hôm nay, Hôm qua, same-year weekday, and cross-year labels", () => {
    // 2026-12-31 15:00 VN
    const refNow = new Date("2026-12-31T08:00:00.000Z");
    const items = [
      { id: "a", createdAt: "2026-12-31T07:30:00.000Z" }, // Hôm nay
      { id: "b", createdAt: "2026-12-30T17:30:00.000Z" }, // 2026-12-31 00:30 VN -> Hôm nay
      { id: "c", createdAt: "2026-12-30T10:00:00.000Z" }, // Hôm qua 30/12
      { id: "d", createdAt: "2026-12-25T05:00:00.000Z" }, // Thứ Sáu, 25/12
      { id: "e", createdAt: "2025-12-20T05:00:00.000Z" }, // 20/12/2025
    ];
    const groups = groupItemsByVietnamDay(items, refNow);
    assert.equal(groups.length, 4);
    assert.equal(groups[0].title, "Hôm nay");
    assert.equal(groups[0].subtitle, "31/12");
    assert.deepEqual(groups[0].items.map((x) => x.id), ["a", "b"]);
    assert.equal(groups[1].title, "Hôm qua");
    assert.equal(groups[1].subtitle, "30/12");
    assert.deepEqual(groups[1].items.map((x) => x.id), ["c"]);
    assert.equal(groups[2].title, "Thứ Sáu, 25/12");
    assert.equal(groups[3].title, "20/12/2025");
  });
});

describe("domain/reports & admin report labels", () => {
  it("normalizes details and provides Vietnamese labels for all reasons/statuses/actions", () => {
    assert.equal(normalizeReportDetails("   spam   nhiều   lần  "), "spam nhiều lần");
    assert.equal(normalizeReportDetails("   "), null);
    assert.equal(normalizeReportDetails("a".repeat(500))?.length, 300);

    for (const r of REPORT_REASONS) {
      assert.ok(REPORT_REASON_LABELS[r]);
    }
    assert.ok(REPORT_STATUS_LABELS.open);
    assert.ok(REPORT_STATUS_LABELS.resolved);
    assert.ok(REPORT_STATUS_LABELS.dismissed);

    assert.ok(ADMIN_ACTION_LABELS["report.dismiss"]);
    assert.ok(ADMIN_ACTION_LABELS["report.resolve"]);
    assert.ok(ADMIN_ACTION_LABELS["report.resolve_and_delete"]);
    assert.equal(ADMIN_TARGET_TYPE_LABELS.content_report, "Báo cáo vi phạm");
  });
});

describe("client/media-file-core rejects TIFF", () => {
  it("excludes .tif/.tiff from accepted image types and file classifier", () => {
    assert.equal(IMAGE_ONLY_ACCEPT.includes("tiff"), false);
    assert.equal(IMAGE_ONLY_ACCEPT.includes(".tif"), false);
    assert.equal(isLikelyImageFile({ name: "scan.tif", type: "" }), false);
    assert.equal(isLikelyImageFile({ name: "scan.tiff", type: "image/tiff" }), false);
  });
});

describe("migration 0024 SQL contract checks", () => {
  it("defines pinned_at on group_members and content_reports table with RLS/unique open index", () => {
    const sqlPath = path.resolve(
      process.cwd(),
      "supabase/migrations/0024_pin_rooms_and_content_reports.sql",
    );
    const sql = fs.readFileSync(sqlPath, "utf8");
    assert.match(sql, /add column if not exists pinned_at timestamptz/i);
    assert.match(sql, /idx_group_members_user_pinned/i);
    assert.match(sql, /create table if not exists public\.content_reports/i);
    assert.match(sql, /uq_content_reports_open_per_reporter/i);
    assert.match(sql, /revoke all on table public\.content_reports from public, anon, authenticated/i);
    assert.match(sql, /notify pgrst, 'reload schema'/i);
  });
});


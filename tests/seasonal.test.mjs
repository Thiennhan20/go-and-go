import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildDeterministicParticles,
  computeSeasonalCacheTtlSeconds,
  isCachedSeasonalPayloadFresh,
  sanitizeSeasonalConfig,
  selectActiveEvent,
  selectEventsNeedingPreparation,
} from "../src/lib/seasonal/schema.ts";

describe("seasonal/schema sanitizeSeasonalConfig", () => {
  it("clamps extreme density/speed/opacity and sanitizes colors & unsafe SVG", () => {
    const config = sanitizeSeasonalConfig(
      {
        badge: "  Tết   2027  ",
        title: "Chúc Mừng Năm Mới",
        subtitle: "Đi chơi vui vẻ cùng hội bạn",
        motion: "invalid-motion",
        densityDesktop: 999,
        densityMobile: 1,
        speedSecondsMin: 2,
        speedSecondsMax: 3,
        opacityLight: 5,
        opacityDark: 0.01,
        garlandColors: ["javascript:alert(1)", "#FFAA00"],
        particles: [
          {
            shape: "custom_svg",
            weight: 99,
            minSize: 1,
            maxSize: 200,
            colorLight: "#D97706",
            colorDark: "not-a-hex",
            customSvg: [
              { tag: "script", d: "alert(1)" },
              { tag: "path", d: "M12 2L14 9L22 12url(evil)" },
              { tag: "circle", cx: 12, cy: 12, r: 5, fill: "#F59E0B" },
              { tag: "path", d: "M12 4 L15 12 L9 12 Z", fill: "#FCD34D" },
            ],
          },
          {
            shape: "custom_svg",
            weight: 1,
            minSize: 6,
            maxSize: 10,
            colorLight: "#AA0000",
            colorDark: "#FF8888",
            customSvg: [{ tag: "foreignObject", d: "<img src=x>" }],
          },
        ],
      },
      "Fallback",
    );

    assert.equal(config.badge, "Tết 2027");
    assert.equal(config.motion, "fall");
    assert.equal(config.densityDesktop, 32);
    assert.equal(config.densityMobile, 4);
    assert.equal(config.speedSecondsMin, 8);
    assert.equal(config.speedSecondsMax, 12);
    assert.equal(config.opacityLight, 0.95);
    assert.equal(config.opacityDark, 0.2);
    assert.equal(config.garlandColors[0], "#C4492D");
    assert.equal(config.garlandColors[1], "#FFAA00");

    assert.equal(config.particles[0].shape, "custom_svg");
    assert.equal(config.particles[0].customSvg?.length, 2);
    assert.equal(config.particles[0].customSvg?.[0].tag, "circle");
    assert.equal(config.particles[0].customSvg?.[1].tag, "path");
    assert.equal(config.particles[0].weight, 6);
    assert.equal(config.particles[0].minSize, 3);
    assert.equal(config.particles[0].maxSize, 22);

    // Nếu customSvg bị loại sạch -> fallback sang spark an toàn
    assert.equal(config.particles[1].shape, "spark");
  });

  it("produces deterministic particles for identical seed", () => {
    const sampleConfig = sanitizeSeasonalConfig(
      {
        badge: "Giáng Sinh An Lành",
        title: "Mùa đông này đi đâu cùng nhau?",
        motion: "fall",
        densityDesktop: 26,
        densityMobile: 10,
        particles: [
          { shape: "dot", weight: 3, minSize: 4, maxSize: 7, colorLight: "#9EB9D3", colorDark: "#F0F7FF" },
          { shape: "snowflake", weight: 1, minSize: 10, maxSize: 14, colorLight: "#688AAE", colorDark: "#D3E8FC" },
        ],
      },
      "Giáng Sinh",
    );
    const a = buildDeterministicParticles(sampleConfig, "rev-abc");
    const b = buildDeterministicParticles(sampleConfig, "rev-abc");
    const c = buildDeterministicParticles(sampleConfig, "rev-xyz");
    assert.equal(a.length, sampleConfig.densityDesktop);
    assert.deepEqual(a, b);
    assert.notDeepEqual(a, c);
  });
});

describe("seasonal/scheduler", () => {
  const events = [
    {
      id: "ev-xmas",
      isEnabled: true,
      autoGenerate: true,
      activeRevisionId: "rev-1",
      startsAt: "2026-12-01T00:00:00+07:00",
      endsAt: "2026-12-29T00:00:00+07:00",
      leadDays: 3,
      retryCount: 0,
    },
    {
      id: "ev-newyear",
      isEnabled: true,
      autoGenerate: true,
      activeRevisionId: null,
      startsAt: "2026-12-29T00:00:00+07:00",
      endsAt: "2027-01-04T00:00:00+07:00",
      leadDays: 3,
      retryCount: 0,
    },
    {
      id: "ev-failed",
      isEnabled: true,
      autoGenerate: true,
      activeRevisionId: null,
      startsAt: "2026-12-28T00:00:00+07:00",
      endsAt: "2027-01-02T00:00:00+07:00",
      leadDays: 3,
      retryCount: 3,
    },
    {
      id: "ev-tet",
      isEnabled: true,
      autoGenerate: true,
      activeRevisionId: null,
      startsAt: "2027-02-02T00:00:00+07:00",
      endsAt: "2027-02-13T00:00:00+07:00",
      leadDays: 4,
      retryCount: 0,
    },
  ];

  it("switches events cleanly at midnight VN and returns null between holidays", () => {
    const duringXmas = new Date("2026-12-28T23:59:59+07:00");
    assert.equal(selectActiveEvent(events, null, duringXmas)?.id, "ev-xmas");

    // Qua 00:00 ngày 29/12: ev-xmas hết hạn, ev-newyear chưa có revision -> tắt hẳn (null)
    const afterXmas = new Date("2026-12-29T00:00:00+07:00");
    assert.equal(selectActiveEvent(events, null, afterXmas), null);

    // Khi ev-newyear đã có revision ready -> tự bật ngay lúc 00:00
    const withNewYearReady = events.map((e) =>
      e.id === "ev-newyear" ? { ...e, activeRevisionId: "rev-ny" } : e,
    );
    assert.equal(selectActiveEvent(withNewYearReady, null, afterXmas)?.id, "ev-newyear");

    // Ngày bình thường giữa các dịp lễ -> null
    assert.equal(
      selectActiveEvent(withNewYearReady, null, new Date("2027-01-15T12:00:00+07:00")),
      null,
    );

    // Pinned event ưu tiên tuyệt đối nếu đã có revision
    assert.equal(
      selectActiveEvent(withNewYearReady, "ev-xmas", new Date("2027-01-15T12:00:00+07:00"))?.id,
      "ev-xmas",
    );
  });

  it("selects only upcoming events inside lead_days that have not hit maxRetries", () => {
    const beforeLead = new Date("2026-12-25T23:59:00+07:00");
    assert.deepEqual(selectEventsNeedingPreparation(events, beforeLead, 3), []);

    // Sáng 26/12 (3 ngày trước 29/12): chỉ lấy ev-newyear (bỏ ev-xmas đã ready, ev-failed đủ 3 retry, ev-tet còn xa)
    const insideLead = new Date("2026-12-26T02:00:00+07:00");
    const due = selectEventsNeedingPreparation(events, insideLead, 3);
    assert.deepEqual(
      due.map((e) => e.id),
      ["ev-newyear"],
    );
  });

  it("handles cache freshness & dynamic TTL for pinned, active, and inactive payloads", () => {
    const now = new Date("2026-12-29T00:00:00+07:00");

    // Pinned event even with expired endsAt stays fresh in Redis and uses max TTL
    const pinnedExpired = {
      active: true,
      eventId: "ev-xmas",
      slug: "xmas",
      name: "Giáng Sinh",
      revisionId: "rev-1",
      version: 1,
      startsAt: "2026-12-01T00:00:00+07:00",
      endsAt: "2026-12-20T00:00:00+07:00",
      bannerUrl: null,
      config: null,
      isPinned: true,
      nextStartsAt: null,
    };
    assert.equal(isCachedSeasonalPayloadFresh(pinnedExpired, now), true);
    assert.equal(computeSeasonalCacheTtlSeconds(pinnedExpired, now, 900), 900);

    // Active unpinned event expiring in 120s clamps TTL to 120s and becomes stale right at endsAt
    const activeEndingSoon = {
      ...pinnedExpired,
      isPinned: false,
      endsAt: "2026-12-29T00:02:00+07:00",
    };
    assert.equal(isCachedSeasonalPayloadFresh(activeEndingSoon, now), true);
    assert.equal(computeSeasonalCacheTtlSeconds(activeEndingSoon, now, 900), 120);
    assert.equal(
      isCachedSeasonalPayloadFresh(activeEndingSoon, new Date("2026-12-29T00:02:00+07:00")),
      false,
    );

    // Inactive payload becomes stale right at nextStartsAt and clamps TTL accordingly
    const inactiveUpcoming = {
      active: false,
      eventId: null,
      slug: null,
      name: null,
      revisionId: null,
      version: null,
      startsAt: null,
      endsAt: null,
      bannerUrl: null,
      config: null,
      isPinned: false,
      nextStartsAt: "2026-12-29T00:05:00+07:00",
    };
    assert.equal(isCachedSeasonalPayloadFresh(inactiveUpcoming, now), true);
    assert.equal(computeSeasonalCacheTtlSeconds(inactiveUpcoming, now, 900), 300);
    assert.equal(
      isCachedSeasonalPayloadFresh(inactiveUpcoming, new Date("2026-12-29T00:05:00+07:00")),
      false,
    );
  });
});


import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  formatVietnameseNominatimAddress,
  stripCountrySuffix,
} from "../src/lib/domain/address-format.ts";
import {
  buildKeysetCursorFilter,
  clampPageLimit,
  decodeTimeIdCursor,
  encodeTimeIdCursor,
  sanitizeSearchToken,
} from "../src/lib/domain/pagination.ts";
import { buildDefaultRoomName } from "../src/lib/domain/room-defaults.ts";
import { formatRemaining24h, isRoomExpired } from "../src/lib/domain/room-expiry.ts";
import { hashRoomPassword, verifyRoomPassword } from "../src/lib/security/room-password.ts";

describe("domain/room-defaults", () => {
  it("builds default room name from display name and truncates safely to 80 chars", () => {
    assert.equal(buildDefaultRoomName("Minh Anh"), "Phòng của Minh Anh");
    assert.equal(buildDefaultRoomName("  Minh   Anh  "), "Phòng của Minh Anh");
    const longName = "A".repeat(120);
    assert.equal(buildDefaultRoomName(longName).length, 80);
  });

  it("falls back to Vietnam date label when display name is missing or blank", () => {
    const now = new Date("2026-12-25T07:00:00.000Z");
    assert.equal(buildDefaultRoomName("", now), "Phòng 25/12");
    assert.equal(buildDefaultRoomName(null, now), "Phòng 25/12");
    assert.equal(buildDefaultRoomName("   ", now), "Phòng 25/12");
  });
});

describe("domain/room-expiry", () => {
  it("detects expired timestamps relative to now", () => {
    const now = new Date("2026-12-17T10:00:00.000Z");
    assert.equal(isRoomExpired("2026-12-17T09:59:59.000Z", now), true);
    assert.equal(isRoomExpired("2026-12-17T10:00:00.000Z", now), true);
    assert.equal(isRoomExpired("2026-12-17T10:05:00.000Z", now), false);
  });

  it("formats remaining 24h labels cleanly", () => {
    const now = new Date("2026-12-17T10:00:00.000Z");
    assert.deepEqual(formatRemaining24h("2026-12-17T09:00:00.000Z", now), {
      expired: true,
      label: "Đã hết 24h",
    });
    assert.deepEqual(formatRemaining24h("2026-12-17T10:25:00.000Z", now), {
      expired: false,
      label: "Còn 25 phút",
    });
    assert.deepEqual(formatRemaining24h("2026-12-17T13:00:00.000Z", now), {
      expired: false,
      label: "Còn 3 giờ",
    });
    assert.deepEqual(formatRemaining24h("2026-12-17T12:15:00.000Z", now), {
      expired: false,
      label: "Còn 2g 15p",
    });
  });
});

describe("security/room-password", () => {
  it("hashes with random salt and verifies matching vs wrong passwords", async () => {
    const hash1 = await hashRoomPassword("bunbo123");
    const hash2 = await hashRoomPassword("bunbo123");
    assert.notEqual(hash1, hash2);
    assert.equal(await verifyRoomPassword("bunbo123", hash1), true);
    assert.equal(await verifyRoomPassword("wrong-pw", hash1), false);
    assert.equal(await verifyRoomPassword("bunbo123", "malformed-hash"), false);
  });
});

describe("domain/pagination", () => {
  it("roundtrips valid ISO timestamp + UUID cursors and rejects forged/invalid cursors", () => {
    const ts = "2026-12-17T10:00:00.123Z";
    const id = "550e8400-e29b-41d4-a716-446655440000";
    const encoded = encodeTimeIdCursor(ts, id);
    assert.deepEqual(decodeTimeIdCursor(encoded), { ts, id });
    assert.equal(decodeTimeIdCursor("not-valid-base64!!!"), null);

    const badUuid = Buffer.from(JSON.stringify({ ts, id: "not-uuid" })).toString("base64url");
    assert.equal(decodeTimeIdCursor(badUuid), null);

    assert.equal(
      buildKeysetCursorFilter({ ts, id }),
      `created_at.lt."${ts}",and(created_at.eq."${ts}",id.lt."${id}")`,
    );
  });

  it("clamps page limits and sanitizes search tokens against PostgREST delimiters", () => {
    assert.equal(clampPageLimit("50", 12, 30), 30);
    assert.equal(clampPageLimit("0", 12, 30), 12);
    assert.equal(clampPageLimit("abc", 12, 30), 12);
    assert.equal(clampPageLimit(8, 12, 30), 8);
    assert.equal(sanitizeSearchToken('  cơm tấm, (quận 1)%\\" '), "cơm tấm quận 1");
  });
});

describe("domain/address-format", () => {
  it("strips country suffix and formats concise Vietnamese addresses", () => {
    assert.equal(
      stripCountrySuffix("12 Nguyễn Huệ, Quận 1, Thành phố Hồ Chí Minh, Việt Nam"),
      "12 Nguyễn Huệ, Quận 1, Thành phố Hồ Chí Minh",
    );

    const structured = formatVietnameseNominatimAddress({
      amenity: "Phở Hòa",
      house_number: "260C",
      road: "Pasteur",
      suburb: "Phường Võ Thị Sáu",
      city_district: "Quận 3",
      city: "Thành phố Hồ Chí Minh",
    });
    assert.equal(structured, "Phở Hòa, 260C Pasteur, Phường Võ Thị Sáu, Quận 3");

    const fallback = formatVietnameseNominatimAddress(
      undefined,
      "Chợ Bến Thành, Phường Bến Thành, Quận 1, Thành phố Hồ Chí Minh, Vietnam",
    );
    assert.equal(fallback, "Chợ Bến Thành, Phường Bến Thành, Quận 1, Thành phố Hồ Chí Minh");
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isAllowedAdminDualKey,
  parseAdminUserIds,
} from "../src/lib/security/admin-allowlist.ts";

describe("security/admin-allowlist", () => {
  it("parses comma/space/semicolon-separated UUIDs case-insensitively and ignores invalid values", () => {
    const uid1 = "550e8400-e29b-41d4-a716-446655440000";
    const uid2 = "A1B2C3D4-E5F6-4789-8012-3456789ABCDE";

    const parsed = parseAdminUserIds(`  ${uid1}, not-a-uuid ; ${uid2}\nfoo@bar.com  `);
    assert.equal(parsed.size, 2);
    assert.equal(parsed.has(uid1.toLowerCase()), true);
    assert.equal(parsed.has(uid2.toLowerCase()), true);

    assert.equal(parseAdminUserIds("").size, 0);
    assert.equal(parseAdminUserIds(undefined).size, 0);
  });

  it("enforces fail-closed dual-key verification", () => {
    const uid = "550e8400-e29b-41d4-a716-446655440000";
    const allowlist = parseAdminUserIds(uid);

    // Đủ cả 2 khóa mới cho phép
    assert.equal(isAllowedAdminDualKey(uid, allowlist, "super_admin"), true);
    assert.equal(isAllowedAdminDualKey(uid.toUpperCase(), allowlist, "admin"), true);

    // Thiếu DB role hoặc role không hợp lệ -> từ chối
    assert.equal(isAllowedAdminDualKey(uid, allowlist, null), false);
    assert.equal(isAllowedAdminDualKey(uid, allowlist, "member"), false);

    // Env allowlist rỗng -> từ chối kể cả khi DB có role
    assert.equal(isAllowedAdminDualKey(uid, new Set(), "super_admin"), false);

    // Có DB role nhưng UUID không có trong env allowlist -> từ chối
    const otherUid = "11111111-2222-4333-8444-555555555555";
    assert.equal(isAllowedAdminDualKey(otherUid, allowlist, "super_admin"), false);

    // UUID không hợp lệ -> từ chối
    assert.equal(isAllowedAdminDualKey("invalid-id", allowlist, "super_admin"), false);
  });
});


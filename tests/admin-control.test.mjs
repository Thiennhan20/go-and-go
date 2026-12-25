import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ADMIN_ACTION_LABELS,
  buildAuditLogsCsv,
  canHardDeleteAdminResource,
  escapeCsvCell,
} from "../src/lib/admin/action-labels.ts";
import {
  DEFAULT_APP_SETTINGS,
  sanitizeAppSettingsPatch,
} from "../src/lib/admin/app-settings-schema.ts";
import { canMutateAdminRole } from "../src/lib/security/admin-allowlist.ts";

describe("admin/rbac canMutateAdminRole", () => {
  const u1 = "11111111-1111-1111-1111-111111111111";
  const u2 = "22222222-2222-2222-2222-222222222222";

  it("blocks regular admins from mutating roles or revoking access", () => {
    const res = canMutateAdminRole({
      actorUserId: u1,
      actorRole: "admin",
      targetUserId: u2,
      targetCurrentRole: "admin",
      action: "revoke",
      remainingSuperAdminCount: 1,
    });
    assert.equal(res.allowed, false);
    assert.equal(res.code, "FORBIDDEN_SUPER_ADMIN_ONLY");
  });

  it("prevents self-revocation and removing the last super_admin", () => {
    const selfRevoke = canMutateAdminRole({
      actorUserId: u1,
      actorRole: "super_admin",
      targetUserId: u1,
      targetCurrentRole: "super_admin",
      action: "revoke",
      remainingSuperAdminCount: 2,
    });
    assert.equal(selfRevoke.allowed, false);
    assert.equal(selfRevoke.code, "CANNOT_REVOKE_SELF");

    const lastSuper = canMutateAdminRole({
      actorUserId: u1,
      actorRole: "super_admin",
      targetUserId: u2,
      targetCurrentRole: "super_admin",
      action: "update_role",
      nextRole: "admin",
      remainingSuperAdminCount: 1,
    });
    assert.equal(lastSuper.allowed, false);
    assert.equal(lastSuper.code, "LAST_SUPER_ADMIN");
  });

  it("allows super_admin to demote/revoke another admin when safe", () => {
    const res = canMutateAdminRole({
      actorUserId: u1,
      actorRole: "super_admin",
      targetUserId: u2,
      targetCurrentRole: "super_admin",
      action: "update_role",
      nextRole: "admin",
      remainingSuperAdminCount: 2,
    });
    assert.equal(res.allowed, true);
  });
});

describe("admin/app-settings sanitizeAppSettingsPatch", () => {
  it("clamps text fields, falls back blank maintenance message, and ignores invalid tones", () => {
    const patched = sanitizeAppSettingsPatch({
      maintenanceMode: true,
      maintenanceMessage: "   ",
      globalNoticeText: "a".repeat(400),
      globalNoticeTone: "invalid_tone",
      allowRegistrations: false,
    });
    assert.equal(patched.maintenanceMode, true);
    assert.equal(patched.maintenanceMessage, DEFAULT_APP_SETTINGS.maintenanceMessage);
    assert.equal(patched.globalNoticeText.length, 280);
    assert.equal(patched.globalNoticeTone, undefined);
    assert.equal(patched.allowRegistrations, false);
  });
});

describe("admin/audit CSV export", () => {
  it("neutralizes formula injection and prepends UTF-8 BOM", () => {
    assert.equal(escapeCsvCell("=SUM(A1:A2)"), `"'=SUM(A1:A2)"`);
    assert.equal(escapeCsvCell(`hello "world"`), `"hello ""world"""`);

    const csv = buildAuditLogsCsv([
      {
        id: "log-1",
        createdAt: "2026-12-23T02:00:00Z",
        action: "room.delete",
        targetType: "group",
        targetId: "grp-1",
        actorEmail: "admin@thiennhan.cv",
        actorUserId: "u-1",
        ipAddress: "1.2.3.4",
        metadata: { name: "=cmd()" },
      },
    ]);
    assert.equal(csv.startsWith("\uFEFF"), true);
    assert.match(csv, /Xóa phòng/);
    assert.match(csv, /grp-1/);
  });
});

describe("admin/soft-delete RBAC & labels", () => {
  it("allows only super_admin to permanently delete resources", () => {
    assert.equal(canHardDeleteAdminResource("super_admin"), true);
    assert.equal(canHardDeleteAdminResource("admin"), false);
  });

  it("includes labels for soft delete, restore, hard delete, and purge trash actions", () => {
    for (const action of [
      "room.soft_delete",
      "room.restore",
      "room.hard_delete",
      "room.purge_trash",
      "photo.soft_delete",
      "photo.restore",
      "photo.hard_delete",
      "comment.soft_delete",
      "comment.restore",
      "comment.hard_delete",
      "user.soft_delete",
      "user.restore",
      "user.hard_delete",
    ]) {
      assert.equal(typeof ADMIN_ACTION_LABELS[action], "string");
      assert.ok(ADMIN_ACTION_LABELS[action].length > 0);
    }
  });
});


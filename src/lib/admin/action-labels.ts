export const ADMIN_ACTION_LABELS: Record<string, string> = {
  "room.delete": "Xóa phòng",
  "room.bulk_delete": "Xóa nhiều phòng",
  "room.purge_expired": "Dọn phòng hết hạn",
  "room.update": "Cập nhật phòng",
  "room.password.set": "Đặt lại mật khẩu phòng",
  "room.password.remove": "Gỡ mật khẩu phòng",
  "room.cover.remove": "Gỡ ảnh bìa phòng",
  "room.lifecycle.extend": "Gia hạn phòng",
  "room.lifecycle.close": "Đóng phòng ngay",
  "room.lifecycle.reopen": "Mở lại phòng",
  "room.member.remove": "Đuổi thành viên",
  "room.owner.transfer": "Chuyển chủ phòng",
  "room.invite.create": "Tạo link mời phòng",
  "room.invite.revoke": "Thu hồi link mời",
  "room.nomination.delete": "Xóa đề xuất địa điểm",
  "room.poll.status": "Đổi trạng thái bình chọn",
  "user.ban": "Khóa tài khoản",
  "user.unban": "Mở khóa tài khoản",
  "user.profile.update": "Sửa hồ sơ người dùng",
  "user.avatar.remove": "Gỡ avatar người dùng",
  "user.email.verify": "Xác minh email thủ công",
  "user.password.reset_link": "Tạo link đặt lại mật khẩu",
  "user.sessions.signout": "Ép đăng xuất thiết bị",
  "user.delete": "Xóa tài khoản",
  "photo.delete": "Xóa ảnh kiểm duyệt",
  "photo.bulk_delete": "Xóa nhiều ảnh",
  "comment.delete": "Xóa bình luận",
  "comment.bulk_delete": "Xóa nhiều bình luận",
  "admin.grant": "Cấp quyền Admin",
  "admin.update_role": "Đổi vai trò Admin",
  "admin.revoke": "Thu hồi quyền Admin",
  "system.settings.update": "Cập nhật cấu hình hệ thống",
  "system.cache.clear": "Xóa bộ nhớ đệm Redis",
  "seasonal.event.generate": "Tạo hiệu ứng AI",
  "seasonal.chat.refine": "Chat sửa hiệu ứng",
  "seasonal.banner.upload": "Tải ảnh banner",
  "seasonal.settings.update": "Đổi cài đặt mùa lễ",
  "seasonal.event.create": "Thêm dịp lễ",
  "seasonal.event.update": "Sửa dịp lễ",
  "seasonal.event.delete": "Xóa dịp lễ",
  "seasonal.revision.activate": "Khôi phục phiên bản",
  "seasonal.revision.delete": "Xóa phiên bản hiệu ứng",
  "seasonal.prepare.run": "Chạy lịch chuẩn bị",
};

export const ADMIN_TARGET_TYPE_LABELS: Record<string, string> = {
  group: "Phòng",
  user: "Người dùng",
  photo: "Ảnh",
  comment: "Bình luận",
  admin_user: "Quản trị viên",
  app_settings: "Cấu hình hệ thống",
  redis_cache: "Bộ nhớ đệm",
  seasonal_event: "Dịp lễ",
  seasonal_settings: "Cài đặt mùa lễ",
};

export function getAdminActionLabel(action: string): string {
  return ADMIN_ACTION_LABELS[action] || action;
}

export function getAdminTargetTypeLabel(targetType: string): string {
  return ADMIN_TARGET_TYPE_LABELS[targetType] || targetType;
}

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let str = typeof value === "string" ? value : JSON.stringify(value);
  if (FORMULA_PREFIX_RE.test(str)) {
    str = `'${str}`;
  }
  const escaped = str.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function buildAuditLogsCsv(
  items: Array<{
    id: string;
    createdAt: string;
    action: string;
    targetType: string;
    targetId: string | null;
    actorEmail: string | null;
    actorUserId: string | null;
    ipAddress: string | null;
    metadata: Record<string, unknown>;
  }>,
): string {
  const headers = [
    "ID",
    "Thời gian",
    "Mã hành động",
    "Hành động",
    "Loại đối tượng",
    "Mã đối tượng",
    "Email thực hiện",
    "UUID thực hiện",
    "IP",
    "Metadata",
  ];
  const rows = items.map((item) =>
    [
      item.id,
      item.createdAt,
      item.action,
      getAdminActionLabel(item.action),
      item.targetType,
      item.targetId ?? "",
      item.actorEmail ?? "",
      item.actorUserId ?? "",
      item.ipAddress ?? "",
      Object.keys(item.metadata ?? {}).length > 0 ? JSON.stringify(item.metadata) : "",
    ]
      .map(escapeCsvCell)
      .join(","),
  );
  return `\uFEFF${[headers.map(escapeCsvCell).join(","), ...rows].join("\r\n")}`;
}

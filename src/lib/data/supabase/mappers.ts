import type { Group, RoomVisibility } from "../../domain/types";
import { createPresignedR2Url } from "../../storage/r2";
import { AppError } from "../repository";

export const POST_PHOTO_URL_TTL = 1800;
export const AVATAR_URL_TTL = 3600;
export const COVER_URL_TTL = 3600;

export interface DbGroupRow {
  id: string;
  name: string;
  created_by: string;
  visibility?: RoomVisibility;
  cover_storage_path?: string | null;
  has_password?: boolean;
  expires_at?: string;
  meeting_lat: number | null;
  meeting_lng: number | null;
  meeting_label: string | null;
  created_at: string;
  updated_at: string;
}

export interface DbCommentRow {
  id: string;
  group_id: string;
  user_id: string;
  content: string;
  created_at: string;
}

export interface DbPhotoRow {
  id: string;
  group_id: string;
  uploaded_by: string;
  storage_path: string;
  thumbnail_storage_path?: string | null;
  caption: string | null;
  location_label?: string | null;
  location_lat?: number | null;
  location_lng?: number | null;
  media_type?: "image" | "video" | null;
  duration_seconds?: number | null;
  mime_type: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  created_at: string;
}

export interface ProfileMeta {
  name: string;
  avatarKey: string | null;
  avatarUrl: string | null;
}

export function computeAvatarFlags(
  avatarKey: string | null | undefined,
  defaultAvatarKey: string | null | undefined,
): { hasCustomAvatar: boolean; hasDefaultAvatar: boolean } {
  const active = avatarKey?.trim() || null;
  const fallback = defaultAvatarKey?.trim() || null;
  return {
    hasCustomAvatar: Boolean(active && active !== fallback),
    hasDefaultAvatar: Boolean(fallback),
  };
}

export function mapGroup(r: DbGroupRow, coverImageUrl: string | null = null): Group {
  return {
    id: r.id,
    name: r.name,
    createdBy: r.created_by,
    visibility: r.visibility ?? "public",
    coverImageUrl,
    hasPassword: Boolean(r.has_password),
    expiresAt:
      r.expires_at ??
      new Date(new Date(r.created_at).getTime() + 24 * 60 * 60 * 1000).toISOString(),
    meetingLat: r.meeting_lat,
    meetingLng: r.meeting_lng,
    meetingLabel: r.meeting_label,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function mapRpcError(error: { message?: string; code?: string }): AppError {
  const msg = error.message || "";
  if (msg.includes("UNAUTHORIZED")) {
    return new AppError("UNAUTHORIZED", "Vui lòng đăng nhập để tiếp tục.", 401);
  }
  if (msg.includes("FORBIDDEN_OWNER_ONLY")) {
    return new AppError("FORBIDDEN_OWNER_ONLY", "Chỉ chủ phòng mới được thực hiện thao tác này.", 403);
  }
  if (msg.includes("FORBIDDEN")) {
    return new AppError("FORBIDDEN", "Bạn chưa có quyền truy cập phòng này.", 403);
  }
  if (msg.includes("GROUP_NOT_FOUND")) {
    return new AppError("GROUP_NOT_FOUND", "Không tìm thấy phòng này.", 404);
  }
  if (msg.includes("ROOM_PASSWORD_REQUIRED")) {
    return new AppError("ROOM_PASSWORD_REQUIRED", "Vui lòng nhập mật khẩu phòng.", 400);
  }
  if (msg.includes("INVALID_ROOM_PASSWORD")) {
    return new AppError("INVALID_ROOM_PASSWORD", "Mật khẩu phòng chưa đúng. Vui lòng thử lại.", 403);
  }
  if (msg.includes("ROOM_PASSWORD_NOT_SET")) {
    return new AppError(
      "ROOM_PASSWORD_NOT_SET",
      "Phòng riêng tư này chưa đặt mật khẩu. Vui lòng dùng link mời từ chủ phòng.",
      403,
    );
  }
  if (msg.includes("INVITE_EXPIRED")) {
    return new AppError("INVITE_EXPIRED", "Link mời này đã hết hạn.", 410);
  }
  if (msg.includes("INVITE_REVOKED")) {
    return new AppError("INVITE_REVOKED", "Link mời này đã bị thu hồi.", 410);
  }
  if (msg.includes("INVITE_NOT_FOUND")) {
    return new AppError("INVITE_NOT_FOUND", "Không tìm thấy link mời.", 404);
  }
  if (msg.includes("POLL_EXPIRED")) {
    return new AppError("POLL_EXPIRED", "Phòng này đã đóng trên sảnh công khai.", 409);
  }
  console.error("[RPC_ERROR]", error.code, msg);
  return new AppError("SERVER_ERROR", "Đã xảy ra lỗi xử lý dữ liệu. Vui lòng thử lại.", 400);
}

export async function signGroupCover(
  group: Group,
  coverStoragePath?: string | null,
): Promise<Group> {
  if (!coverStoragePath) return group;
  const url = await createPresignedR2Url(coverStoragePath, COVER_URL_TTL);
  return {
    ...group,
    coverImageUrl: url || null,
  };
}

export function maskGroupLocationForNonMember(group: Group): Group {
  return {
    ...group,
    meetingLat: null,
    meetingLng: null,
    meetingLabel: null,
  };
}

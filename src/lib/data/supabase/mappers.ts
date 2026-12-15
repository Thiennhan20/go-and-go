import type {
  DailyPoll,
  Group,
  GroupPlace,
  PlaceVisit,
  RoomVisibility,
  SessionType,
} from "../../domain/types";
import { createPresignedR2Url } from "../../storage/r2";
import { AppError } from "../repository";

export const POST_PHOTO_URL_TTL = 900;
export const AVATAR_URL_TTL = 3600;
export const COVER_URL_TTL = 3600;

export interface DbGroupRow {
  id: string;
  name: string;
  created_by: string;
  visibility?: RoomVisibility;
  session_type?: SessionType;
  description?: string | null;
  cover_storage_path?: string | null;
  has_password?: boolean;
  expires_at?: string;
  meeting_lat: number | null;
  meeting_lng: number | null;
  meeting_label: string | null;
  search_radius_m: number;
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

export interface DbPlaceRow {
  id: string;
  group_id: string;
  source: "google" | "manual";
  google_place_id: string | null;
  manual_name: string | null;
  manual_address: string | null;
  category: GroupPlace["category"];
  lat: number | null;
  lng: number | null;
  created_by: string | null;
  created_at: string;
}

export interface DbPollRow {
  id: string;
  group_id: string;
  poll_date: string;
  status: DailyPoll["status"];
  opened_by: string;
  expires_at?: string;
  winning_nomination_id: string | null;
  winning_place_id: string | null;
  finalized_mode: DailyPoll["finalizedMode"];
  finalized_by: string | null;
  finalized_at: string | null;
  created_at: string;
}

export interface DbVisitRow {
  id: string;
  group_id: string;
  place_id: string;
  poll_id: string;
  visited_date: string;
  confirmed_by: string;
  confirmed_at: string;
}

export interface DbPhotoRow {
  id: string;
  group_id: string;
  poll_id: string;
  uploaded_by: string;
  storage_path: string;
  thumbnail_storage_path?: string | null;
  caption: string | null;
  location_label?: string | null;
  location_lat?: number | null;
  location_lng?: number | null;
  mime_type: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  created_at: string;
}

export interface DbNominationRow {
  id: string;
  poll_id: string;
  group_id: string;
  place_id: string;
  nominated_by: string;
  nomination_order: number;
  created_at: string;
}

export interface DbVoteRow {
  nomination_id: string;
  poll_id: string;
  user_id: string;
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
    sessionType: r.session_type ?? "hangout",
    description: r.description ?? null,
    coverImageUrl,
    hasPassword: Boolean(r.has_password),
    expiresAt:
      r.expires_at ??
      new Date(new Date(r.created_at).getTime() + 24 * 60 * 60 * 1000).toISOString(),
    meetingLat: r.meeting_lat,
    meetingLng: r.meeting_lng,
    meetingLabel: r.meeting_label,
    searchRadiusM: r.search_radius_m,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function mapPlace(r: DbPlaceRow): GroupPlace {
  return {
    id: r.id,
    groupId: r.group_id,
    source: r.source,
    googlePlaceId: r.google_place_id,
    manualName: r.manual_name,
    manualAddress: r.manual_address,
    category: r.category,
    lat: r.lat,
    lng: r.lng,
    createdBy: r.created_by,
    createdAt: r.created_at,
  };
}

export function mapPoll(r: DbPollRow): DailyPoll {
  return {
    id: r.id,
    groupId: r.group_id,
    pollDate: r.poll_date,
    status: r.status,
    openedBy: r.opened_by,
    expiresAt:
      r.expires_at ??
      new Date(new Date(r.created_at).getTime() + 24 * 60 * 60 * 1000).toISOString(),
    winningNominationId: r.winning_nomination_id,
    winningPlaceId: r.winning_place_id,
    finalizedMode: r.finalized_mode,
    finalizedBy: r.finalized_by,
    finalizedAt: r.finalized_at,
    createdAt: r.created_at,
  };
}

export function mapVisit(r: DbVisitRow): PlaceVisit {
  return {
    id: r.id,
    groupId: r.group_id,
    placeId: r.place_id,
    pollId: r.poll_id,
    visitedDate: r.visited_date,
    confirmedBy: r.confirmed_by,
    confirmedAt: r.confirmed_at,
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
  if (msg.includes("POLL_NOT_FOUND")) {
    return new AppError("POLL_NOT_FOUND", "Không tìm thấy phiên hoạt động này.", 404);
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
    return new AppError("POLL_EXPIRED", "Phòng đã hết hạn 24 giờ nên chỉ được phép xem.", 409);
  }
  if (msg.includes("POLL_CLOSED")) {
    return new AppError("POLL_CLOSED", "Phòng đã chốt địa điểm.", 409);
  }
  if (msg.includes("MANUAL_SELECTION_REQUIRED")) {
    return new AppError(
      "MANUAL_SELECTION_REQUIRED",
      "Chưa có phiếu nào. Chủ phòng vui lòng chọn một địa điểm để chốt thủ công.",
      400,
    );
  }
  if (msg.includes("NO_NOMINATIONS")) {
    return new AppError("NO_NOMINATIONS", "Cần ít nhất một địa điểm được đề xuất trước khi chốt.", 400);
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


import type { ReportReason, ReportTargetType } from "../domain/reports";
import type {
  Group,
  GroupAccessPreview,
  GroupInvite,
  GroupOverviewPayload,
  GroupSummary,
  GroupSwitcherItem,
  InvitePreview,
  LobbyRoomCard,
  LunchPhoto,
  PaginatedResult,
  Profile,
  PublicPhotoFeedItem,
  RoomComment,
  RoomHubPayload,
  RoomVisibility,
} from "../domain/types";

export class AppError extends Error {
  status: number;
  code: string;

  constructor(code: string, message: string, status: number = 400) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.status = status;
  }
}

export interface RegisterInput {
  email: string;
  password: string;
  displayName: string;
  nextPath?: string;
}

export interface RegisterResult {
  ok: true;
  requiresEmailConfirmation: true;
}

export interface LoginResult {
  profile: Profile;
  needsDisplayName: boolean;
  expiresAt: number | null;
}

export interface RealtimeTokenResult {
  accessToken: string | null;
  expiresAt: number | null;
}

export interface CreateGroupInput {
  name?: string | null;
  visibility?: RoomVisibility;
  meetingLat?: number | null;
  meetingLng?: number | null;
  meetingLabel?: string | null;
  roomPassword?: string | null;
  coverBuffer: Buffer;
}

export interface UpdateGroupInput {
  name?: string;
  visibility?: RoomVisibility;
  meetingLat?: number | null;
  meetingLng?: number | null;
  meetingLabel?: string | null;
  roomPassword?: string | null;
}

export interface UploadPhotoInput {
  fileBuffer: Buffer;
  thumbBuffer?: Buffer | null;
  caption?: string | null;
  locationLabel?: string | null;
  locationLat?: number | null;
  locationLng?: number | null;
}

export interface CreatePhotoUploadTicketInput {
  sizeBytes: number;
  thumbSizeBytes?: number | null;
  mimeType?: string | null;
  mediaType?: "image" | "video" | null;
  fileName?: string | null;
}

export interface DirectPhotoUploadTicket {
  photoId: string;
  objectKey: string;
  thumbKey: string | null;
  uploadUrl: string;
  thumbUploadUrl: string | null;
  contentType: string;
  thumbContentType: string | null;
  mediaType: "image" | "video";
  expiresIn: number;
}

export interface CommitDirectPhotoInput {
  photoId: string;
  objectKey: string;
  thumbKey?: string | null;
  mimeType?: string | null;
  mediaType?: "image" | "video" | null;
  durationSeconds?: number | null;
  width?: number | null;
  height?: number | null;
  caption?: string | null;
  locationLabel?: string | null;
  locationLat?: number | null;
  locationLng?: number | null;
}

export interface ListLobbyRoomsOptions {
  cursor?: string | null;
  limit?: number;
  q?: string | null;
  visibility?: RoomVisibility | "all";
}

export interface CursorPageOptions {
  cursor?: string | null;
  limit?: number;
}

export interface ListMyGroupsOptions extends CursorPageOptions {
  q?: string | null;
  pinnedOnly?: boolean;
}

export interface CreateContentReportInput {
  targetType: ReportTargetType;
  targetId: string;
  reason: ReportReason;
  details?: string | null;
}

export interface RoomCommentsPageOptions {
  before?: string | null;
  limit?: number;
}

export interface DataRepository {
  registerWithPassword(input: RegisterInput): Promise<RegisterResult>;
  loginWithPassword(email: string, password: string): Promise<LoginResult>;
  resendVerificationEmail(email: string, nextPath?: string): Promise<{ ok: true }>;
  requestPasswordReset(email: string): Promise<{ ok: true }>;
  updatePassword(newPassword: string): Promise<{ ok: true }>;
  getRealtimeAccessToken(): Promise<RealtimeTokenResult>;
  getCurrentProfile(): Promise<Profile | null>;
  updateDisplayName(displayName: string): Promise<Profile>;
  uploadAvatar(fileBuffer: Buffer): Promise<Profile>;
  deleteAvatar(): Promise<Profile>;
  logout(): Promise<void>;

  previewInvite(token: string): Promise<InvitePreview>;
  joinGroupByInvite(token: string): Promise<{ groupId: string }>;
  joinGroup(groupId: string, password?: string | null): Promise<{ groupId: string }>;

  listLobbyRoomsPage(options?: ListLobbyRoomsOptions): Promise<PaginatedResult<LobbyRoomCard>>;
  listPublicPhotoFeedPage(options?: CursorPageOptions): Promise<PaginatedResult<PublicPhotoFeedItem>>;
  listMyGroupsPage(options?: ListMyGroupsOptions): Promise<PaginatedResult<GroupSummary>>;
  togglePinGroup(
    groupId: string,
    pinned: boolean,
  ): Promise<{ groupId: string; pinnedAt: string | null }>;
  listMyGroupSwitcher(): Promise<GroupSwitcherItem[]>;
  getGroupAccessPreview(groupId: string): Promise<GroupAccessPreview | null>;
  createGroup(input: CreateGroupInput): Promise<Group>;
  getGroupOverview(groupId: string): Promise<GroupOverviewPayload>;
  updateGroup(groupId: string, input: UpdateGroupInput): Promise<Group>;
  deleteGroup(groupId: string): Promise<void>;
  createOrRotateInvite(groupId: string): Promise<GroupInvite>;
  revokeActiveInvite(groupId: string): Promise<void>;
  removeMember(groupId: string, targetUserId: string): Promise<void>;

  getRoomHub(groupId: string): Promise<RoomHubPayload>;

  listRoomPhotosPage(groupId: string, options?: CursorPageOptions): Promise<PaginatedResult<LunchPhoto>>;
  createDirectPhotoUploadTicket(
    groupId: string,
    input: CreatePhotoUploadTicketInput,
  ): Promise<DirectPhotoUploadTicket>;
  abortDirectPhotoUploadTicket(groupId: string, photoId: string): Promise<void>;
  commitDirectLunchPhoto(
    groupId: string,
    input: CommitDirectPhotoInput,
  ): Promise<LunchPhoto>;
  uploadLunchPhoto(
    groupId: string,
    input: UploadPhotoInput,
  ): Promise<LunchPhoto>;
  refreshPhotoSignedUrl(
    groupId: string,
    photoId: string,
    options?: { download?: boolean },
  ): Promise<string>;
  deleteLunchPhoto(groupId: string, photoId: string): Promise<void>;
  createContentReport(
    groupId: string,
    input: CreateContentReportInput,
  ): Promise<{ id: string }>;

  togglePhotoLike(
    groupId: string,
    photoId: string,
  ): Promise<{ liked: boolean; likeCount: number }>;
  listRoomCommentsPage(
    groupId: string,
    options?: RoomCommentsPageOptions,
  ): Promise<PaginatedResult<RoomComment>>;
  addRoomComment(groupId: string, content: string): Promise<RoomComment>;
  deleteRoomComment(groupId: string, commentId: string): Promise<void>;
}

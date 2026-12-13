import type {
  DailyPoll,
  Group,
  GroupInvite,
  GroupOverviewPayload,
  GroupPlace,
  GroupSummary,
  GroupSwitcherItem,
  HydratedPlace,
  InvitePreview,
  LobbyRoomCard,
  LunchPhoto,
  MealAlbumGroup,
  PaginatedResult,
  PlaceCategory,
  PlaceSource,
  PlaceVisit,
  PollDetail,
  Profile,
  PublicPhotoFeedItem,
  RoomComment,
  RoomVisibility,
  SessionType,
  TodayPollPayload,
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

export interface RequestOtpResult {
  ok: true;
}

export interface VerifyOtpResult {
  profile: Profile;
  needsDisplayName: boolean;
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

export interface LoginResult extends VerifyOtpResult {
  expiresAt: number | null;
}

export interface RefreshSessionResult {
  ok: true;
  expiresAt: number | null;
}

export interface RealtimeTokenResult {
  accessToken: string | null;
  expiresAt: number | null;
}

export interface CreateGroupInput {
  name: string;
  visibility?: RoomVisibility;
  sessionType?: SessionType;
  description?: string | null;
  meetingLat?: number | null;
  meetingLng?: number | null;
  meetingLabel?: string | null;
  searchRadiusM?: number;
  coverBuffer: Buffer;
}

export interface UpdateGroupInput {
  name?: string;
  visibility?: RoomVisibility;
  sessionType?: SessionType;
  description?: string | null;
  meetingLat?: number | null;
  meetingLng?: number | null;
  meetingLabel?: string | null;
  searchRadiusM?: number;
}

export interface CreatePlaceInput {
  source: PlaceSource;
  googlePlaceId?: string | null;
  manualName?: string | null;
  manualAddress?: string | null;
  category: PlaceCategory;
  lat?: number | null;
  lng?: number | null;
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
}

export interface DirectPhotoUploadTicket {
  photoId: string;
  objectKey: string;
  thumbKey: string | null;
  uploadUrl: string;
  thumbUploadUrl: string | null;
  expiresIn: number;
}

export interface CommitDirectPhotoInput {
  photoId: string;
  objectKey: string;
  thumbKey?: string | null;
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
  session?: SessionType | "all";
  visibility?: RoomVisibility | "all";
  showExpired?: boolean;
}

export interface CursorPageOptions {
  cursor?: string | null;
  limit?: number;
}

export interface RoomCommentsPageOptions {
  before?: string | null;
  limit?: number;
}

export interface DataRepository {
  requestOtp(email: string, nextPath?: string): Promise<RequestOtpResult>;
  verifyOtp(email: string, token: string): Promise<VerifyOtpResult>;
  registerWithPassword(input: RegisterInput): Promise<RegisterResult>;
  loginWithPassword(email: string, password: string): Promise<LoginResult>;
  refreshSession(): Promise<RefreshSessionResult>;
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
  joinPublicGroup(groupId: string): Promise<{ groupId: string }>;

  listLobbyRooms(): Promise<LobbyRoomCard[]>;
  listLobbyRoomsPage(options?: ListLobbyRoomsOptions): Promise<PaginatedResult<LobbyRoomCard>>;
  listPublicPhotoFeed(): Promise<PublicPhotoFeedItem[]>;
  listPublicPhotoFeedPage(options?: CursorPageOptions): Promise<PaginatedResult<PublicPhotoFeedItem>>;
  listMyGroups(): Promise<GroupSummary[]>;
  listMyGroupsPage(options?: CursorPageOptions): Promise<PaginatedResult<GroupSummary>>;
  listMyGroupSwitcher(): Promise<GroupSwitcherItem[]>;
  verifyPlacesAccess(groupId: string): Promise<{ userId: string }>;
  getGroupHeader(groupId: string): Promise<Pick<Group, "name" | "description">>;
  createGroup(input: CreateGroupInput): Promise<Group>;
  getGroupOverview(groupId: string): Promise<GroupOverviewPayload>;
  updateGroup(groupId: string, input: UpdateGroupInput): Promise<Group>;
  createOrRotateInvite(groupId: string): Promise<GroupInvite>;
  revokeActiveInvite(groupId: string): Promise<void>;
  removeMember(groupId: string, targetUserId: string): Promise<void>;

  listGroupPlaces(groupId: string): Promise<HydratedPlace[]>;
  createOrGetPlace(groupId: string, input: CreatePlaceInput): Promise<GroupPlace>;

  getTodayPoll(groupId: string): Promise<TodayPollPayload>;
  getPollDetail(groupId: string, pollId: string): Promise<PollDetail>;
  openDailyPoll(groupId: string): Promise<DailyPoll>;
  nominatePlace(groupId: string, pollId: string, input: CreatePlaceInput): Promise<PollDetail>;
  setVote(
    groupId: string,
    pollId: string,
    nominationId: string,
    selected: boolean,
  ): Promise<PollDetail>;
  finalizePoll(
    groupId: string,
    pollId: string,
    manualNominationId?: string | null,
  ): Promise<PollDetail>;
  confirmVisit(groupId: string, pollId: string): Promise<PlaceVisit>;

  listPhotoAlbum(groupId: string): Promise<MealAlbumGroup[]>;
  listRoomPhotosPage(groupId: string, options?: CursorPageOptions): Promise<PaginatedResult<LunchPhoto>>;
  createDirectPhotoUploadTicket(
    groupId: string,
    pollId: string,
    input: CreatePhotoUploadTicketInput,
  ): Promise<DirectPhotoUploadTicket>;
  commitDirectLunchPhoto(
    groupId: string,
    pollId: string,
    input: CommitDirectPhotoInput,
  ): Promise<LunchPhoto>;
  uploadLunchPhoto(
    groupId: string,
    pollId: string,
    input: UploadPhotoInput,
  ): Promise<LunchPhoto>;
  refreshPhotoSignedUrl(groupId: string, photoId: string): Promise<string>;
  deleteLunchPhoto(groupId: string, photoId: string): Promise<void>;

  togglePhotoLike(
    groupId: string,
    photoId: string,
  ): Promise<{ liked: boolean; likeCount: number }>;
  listRoomComments(groupId: string): Promise<RoomComment[]>;
  listRoomCommentsPage(
    groupId: string,
    options?: RoomCommentsPageOptions,
  ): Promise<PaginatedResult<RoomComment>>;
  addRoomComment(groupId: string, content: string): Promise<RoomComment>;
  deleteRoomComment(groupId: string, commentId: string): Promise<void>;
}

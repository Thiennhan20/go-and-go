export type GroupRole = "owner" | "member";

export type RoomVisibility = "public" | "private";

export type SessionType = "morning" | "lunch" | "afternoon" | "evening" | "hangout";

export type PlaceSource = "google" | "manual";

export type PlaceCategory =
  | "restaurant"
  | "cafe"
  | "takeaway"
  | "convenience"
  | "other";

export type PollStatus = "open" | "finalized" | "expired";

export type FinalizedMode = "top_voted" | "manual_no_votes";

export type AuthProvider = "email" | "google";

export interface Profile {
  id: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  hasCustomAvatar?: boolean;
  hasDefaultAvatar?: boolean;
  authProvider?: AuthProvider;
  createdAt: string;
}

export interface Group {
  id: string;
  name: string;
  createdBy: string;
  visibility: RoomVisibility;
  sessionType: SessionType;
  description: string | null;
  coverImageUrl: string | null;
  hasPassword?: boolean;
  expiresAt: string;
  meetingLat: number | null;
  meetingLng: number | null;
  meetingLabel: string | null;
  searchRadiusM: number;
  createdAt: string;
  updatedAt: string;
}

export interface GroupMember {
  id: string;
  groupId: string;
  userId: string;
  role: GroupRole;
  displayName: string;
  avatarUrl: string | null;
  joinedAt: string;
}

export interface GroupInvite {
  id: string;
  groupId: string;
  token: string;
  createdBy: string;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
}

export interface InvitePreview {
  status: "valid" | "expired" | "revoked" | "not_found";
  groupId?: string;
  groupName?: string;
  memberCount?: number;
  expiresAt?: string;
}

export interface GroupPlace {
  id: string;
  groupId: string;
  source: PlaceSource;
  googlePlaceId: string | null;
  manualName: string | null;
  manualAddress: string | null;
  category: PlaceCategory;
  lat: number | null;
  lng: number | null;
  createdBy: string | null;
  createdAt: string;
}

export interface GoogleAttribution {
  provider: string;
  providerUri?: string;
}

export interface HydratedPlace extends GroupPlace {
  displayName: string;
  displayAddress: string | null;
  googleMapsUrl: string;
  attributions?: GoogleAttribution[];
  googleHydrated?: boolean;
}

export interface DailyPoll {
  id: string;
  groupId: string;
  pollDate: string;
  status: PollStatus;
  openedBy: string;
  expiresAt: string;
  winningNominationId: string | null;
  winningPlaceId: string | null;
  finalizedMode: FinalizedMode | null;
  finalizedBy: string | null;
  finalizedAt: string | null;
  createdAt: string;
}

export interface RankedNomination {
  id: string;
  pollId: string;
  groupId: string;
  placeId: string;
  nominatedBy: string;
  nominatedByName: string;
  nominationOrder: number;
  createdAt: string;
  place: HydratedPlace;
  voteCount: number;
  voterUserIds: string[];
  voterNames: string[];
  votedByMe: boolean;
  lastVisitedDate: string | null;
  tieBreakReason: string | null;
}

export interface PlaceVisit {
  id: string;
  groupId: string;
  placeId: string;
  pollId: string;
  visitedDate: string;
  confirmedBy: string;
  confirmedAt: string;
}

export interface LunchPhoto {
  id: string;
  groupId: string;
  pollId: string;
  uploadedBy: string;
  uploadedByName: string;
  uploadedByAvatarUrl: string | null;
  caption: string | null;
  locationLabel: string | null;
  locationLat: number | null;
  locationLng: number | null;
  googleMapsUrl: string | null;
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  createdAt: string;
  signedUrl: string;
  thumbnailUrl?: string;
  canDelete: boolean;
  likeCount: number;
  likedByMe: boolean;
}

export interface RoomComment {
  id: string;
  groupId: string;
  userId: string;
  authorName: string;
  authorAvatarUrl: string | null;
  content: string;
  createdAt: string;
  canDelete: boolean;
}

export interface PollDetail {
  poll: DailyPoll;
  nominations: RankedNomination[];
  uniqueVoterCount: number;
  totalMemberCount: number;
  visit: PlaceVisit | null;
  photos: LunchPhoto[];
  winningNomination: RankedNomination | null;
  isReadOnly: boolean;
}

export interface PaginatedResult<T> {
  items: T[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface TodayPollPayload {
  vietnamDate: string;
  group: Group;
  myRole: GroupRole | null;
  isMember: boolean;
  isOwner: boolean;
  isAuthenticated: boolean;
  isExpired: boolean;
  memberCount: number;
  pollDetail: PollDetail | null;
  photos: LunchPhoto[];
  comments: RoomComment[];
  photosNextCursor?: string | null;
  photosHasMore?: boolean;
  totalPhotoCount?: number;
  commentsNextCursor?: string | null;
  commentsHasMore?: boolean;
  totalCommentCount?: number;
}

export interface PollHistoryItem {
  poll: DailyPoll;
  winningPlace: HydratedPlace | null;
  visit: PlaceVisit | null;
  totalVotes: number;
  photoCount: number;
  nominations: RankedNomination[];
}

export interface ExplorePlaceResult {
  googlePlaceId: string;
  name: string;
  address: string | null;
  category: PlaceCategory;
  primaryTypeLabel: string;
  lat: number;
  lng: number;
  attributions: GoogleAttribution[];
}

export interface PlacesSearchResponse {
  status: "ok" | "unconfigured" | "quota_exceeded" | "rate_limited" | "error";
  message?: string;
  results: ExplorePlaceResult[];
  source: "nearby" | "text" | "saved";
}

export interface GroupSummary {
  group: Group;
  role: GroupRole;
  memberCount: number;
  todayStatus: PollStatus | "none";
}

export interface GroupSwitcherItem {
  id: string;
  name: string;
  memberCount: number;
}

export interface GroupOverviewPayload {
  group: Group;
  myRole: GroupRole | null;
  isMember: boolean;
  memberCount: number;
  members: GroupMember[];
  activeInvite: GroupInvite | null;
  history: PollHistoryItem[];
  savedPlaces: HydratedPlace[];
}

export type GroupAccessPreview =
  | {
      status: "accessible";
      groupId: string;
      name: string;
      description: string | null;
    }
  | {
      status: "locked_private";
      groupId: string;
      name: string;
      description: string | null;
      coverImageUrl: string | null;
      creatorName: string;
      creatorAvatarUrl: string | null;
      sessionType: SessionType;
      expiresAt: string;
      isExpired: boolean;
      hasPassword: boolean;
    };

export interface LobbyRoomCard {
  group: Group;
  creatorName: string;
  creatorAvatarUrl: string | null;
  memberCount: number;
  isMember: boolean;
  myRole: GroupRole | null;
  isExpired: boolean;
  activeStatus: PollStatus | "none";
  nominationCount: number;
  photoCount: number;
  likeCount: number;
  commentCount: number;
  coverPhoto: LunchPhoto | null;
  winningPlaceName: string | null;
}

export interface PublicPhotoFeedItem {
  photo: LunchPhoto;
  groupId: string;
  groupName: string;
  sessionType: SessionType;
  pollDate: string;
}

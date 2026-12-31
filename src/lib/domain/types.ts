export type GroupRole = "owner" | "member";

export type RoomVisibility = "public" | "private";

export type AuthProvider = "email" | "google";

export interface Profile {
  id: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  hasCustomAvatar?: boolean;
  hasDefaultAvatar?: boolean;
  authProvider?: AuthProvider;
  isAdmin?: boolean;
  createdAt: string;
}

export interface Group {
  id: string;
  name: string;
  createdBy: string;
  visibility: RoomVisibility;
  coverImageUrl: string | null;
  hasPassword?: boolean;
  expiresAt: string;
  meetingLat: number | null;
  meetingLng: number | null;
  meetingLabel: string | null;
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

export interface LunchPhoto {
  id: string;
  groupId: string;
  uploadedBy: string;
  uploadedByName: string;
  uploadedByAvatarUrl: string | null;
  caption: string | null;
  locationLabel: string | null;
  locationLat: number | null;
  locationLng: number | null;
  googleMapsUrl: string | null;
  mediaType?: "image" | "video";
  durationSeconds?: number | null;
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

export interface PaginatedResult<T> {
  items: T[];
  nextCursor: string | null;
  hasMore: boolean;
  totalCount?: number;
}

export interface RoomHubPayload {
  vietnamDate: string;
  group: Group;
  myRole: GroupRole | null;
  isMember: boolean;
  isOwner: boolean;
  isAuthenticated: boolean;
  viewerId?: string | null;
  isExpired: boolean;
  memberCount: number;
  activeInviteToken: string | null;
  photos: LunchPhoto[];
  comments: RoomComment[];
  photosNextCursor?: string | null;
  photosHasMore?: boolean;
  totalPhotoCount?: number;
  commentsNextCursor?: string | null;
  commentsHasMore?: boolean;
  totalCommentCount?: number;
}

export interface GroupSummary {
  group: Group;
  role: GroupRole;
  memberCount: number;
  pinnedAt?: string | null;
  isPinned?: boolean;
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
}

export type GroupAccessPreview =
  | {
      status: "accessible";
      groupId: string;
      name: string;
      isOwner: boolean;
    }
  | {
      status: "closed_expired";
      groupId: string;
    }
  | {
      status: "locked_private";
      groupId: string;
      name: string;
      coverImageUrl: string | null;
      creatorName: string;
      creatorAvatarUrl: string | null;
      expiresAt: string;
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
  photoCount: number;
  likeCount: number;
  commentCount: number;
}

export interface PublicPhotoFeedItem {
  photo: LunchPhoto;
  groupId: string;
  groupName: string;
  createdDate: string;
}

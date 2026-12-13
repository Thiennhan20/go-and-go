import { cache } from "react";
import type {
  CursorPageOptions,
  DataRepository,
  ListLobbyRoomsOptions,
  RoomCommentsPageOptions,
} from "./repository";
import * as authOps from "./supabase/auth";
import { SupabaseRepoContext } from "./supabase/context";
import * as placeOps from "./supabase/places";
import * as pollOps from "./supabase/polls";
import * as roomOps from "./supabase/rooms";
import * as socialOps from "./supabase/social-photos";

export class SupabaseRepository implements DataRepository {
  private readonly ctx = new SupabaseRepoContext();

  requestOtp(email: string, nextPath?: string) {
    return authOps.requestOtp(this.ctx, email, nextPath);
  }

  verifyOtp(email: string, token: string) {
    return authOps.verifyOtp(this.ctx, email, token);
  }

  registerWithPassword(input: Parameters<DataRepository["registerWithPassword"]>[0]) {
    return authOps.registerWithPassword(this.ctx, input);
  }

  loginWithPassword(email: string, password: string) {
    return authOps.loginWithPassword(this.ctx, email, password);
  }

  refreshSession() {
    return authOps.refreshSession(this.ctx);
  }

  resendVerificationEmail(email: string, nextPath?: string) {
    return authOps.resendVerificationEmail(this.ctx, email, nextPath);
  }

  requestPasswordReset(email: string) {
    return authOps.requestPasswordReset(this.ctx, email);
  }

  updatePassword(newPassword: string) {
    return authOps.updatePassword(this.ctx, newPassword);
  }

  getRealtimeAccessToken() {
    return authOps.getRealtimeAccessToken(this.ctx);
  }

  readonly getCurrentProfile = cache(() => authOps.getCurrentProfile(this.ctx));

  updateDisplayName(displayName: string) {
    return authOps.updateDisplayName(this.ctx, displayName);
  }

  uploadAvatar(fileBuffer: Buffer) {
    return authOps.uploadAvatar(this.ctx, fileBuffer);
  }

  deleteAvatar() {
    return authOps.deleteAvatar(this.ctx);
  }

  logout() {
    return authOps.logout();
  }

  previewInvite(token: string) {
    return roomOps.previewInvite(token);
  }

  joinGroupByInvite(token: string) {
    return roomOps.joinGroupByInvite(this.ctx, token);
  }

  joinPublicGroup(groupId: string) {
    return roomOps.joinPublicGroup(this.ctx, groupId);
  }

  listLobbyRooms() {
    return roomOps.listLobbyRooms(this.ctx);
  }

  listLobbyRoomsPage(options?: ListLobbyRoomsOptions) {
    return roomOps.listLobbyRoomsPage(this.ctx, options);
  }

  listPublicPhotoFeed() {
    return roomOps.listPublicPhotoFeed(this.ctx);
  }

  listPublicPhotoFeedPage(options?: CursorPageOptions) {
    return roomOps.listPublicPhotoFeedPage(this.ctx, options);
  }

  listMyGroupSwitcher() {
    return roomOps.listMyGroupSwitcher(this.ctx);
  }

  listMyGroups() {
    return roomOps.listMyGroups(this.ctx);
  }

  listMyGroupsPage(options?: CursorPageOptions) {
    return roomOps.listMyGroupsPage(this.ctx, options);
  }

  verifyPlacesAccess(groupId: string) {
    return this.ctx.verifyPlacesAccess(groupId);
  }

  getGroupHeader(groupId: string) {
    return this.ctx.getGroupHeader(groupId);
  }

  createGroup(input: Parameters<DataRepository["createGroup"]>[0]) {
    return roomOps.createGroup(this.ctx, input);
  }

  getGroupOverview(groupId: string) {
    return roomOps.getGroupOverview(this.ctx, groupId);
  }

  updateGroup(groupId: string, input: Parameters<DataRepository["updateGroup"]>[1]) {
    return roomOps.updateGroup(this.ctx, groupId, input);
  }

  createOrRotateInvite(groupId: string) {
    return roomOps.createOrRotateInvite(this.ctx, groupId);
  }

  revokeActiveInvite(groupId: string) {
    return roomOps.revokeActiveInvite(this.ctx, groupId);
  }

  removeMember(groupId: string, targetUserId: string) {
    return roomOps.removeMember(this.ctx, groupId, targetUserId);
  }

  listGroupPlaces(groupId: string) {
    return placeOps.listGroupPlaces(this.ctx, groupId);
  }

  createOrGetPlace(groupId: string, input: Parameters<DataRepository["createOrGetPlace"]>[1]) {
    return placeOps.createOrGetPlace(this.ctx, groupId, input);
  }

  readonly getTodayPoll = cache((groupId: string) => pollOps.getTodayPoll(this.ctx, groupId));

  getPollDetail(groupId: string, pollId: string) {
    return pollOps.getPollDetail(this.ctx, groupId, pollId);
  }

  openDailyPoll(groupId: string) {
    return pollOps.openDailyPoll(this.ctx, groupId);
  }

  nominatePlace(
    groupId: string,
    pollId: string,
    input: Parameters<DataRepository["nominatePlace"]>[2],
  ) {
    return pollOps.nominatePlace(this.ctx, groupId, pollId, input);
  }

  setVote(groupId: string, pollId: string, nominationId: string, selected: boolean) {
    return pollOps.setVote(this.ctx, groupId, pollId, nominationId, selected);
  }

  finalizePoll(groupId: string, pollId: string, manualNominationId?: string | null) {
    return pollOps.finalizePoll(this.ctx, groupId, pollId, manualNominationId);
  }

  confirmVisit(groupId: string, pollId: string) {
    return pollOps.confirmVisit(this.ctx, groupId, pollId);
  }

  listPhotoAlbum(groupId: string) {
    return socialOps.listPhotoAlbum(this.ctx, groupId);
  }

  listRoomPhotosPage(groupId: string, options?: CursorPageOptions) {
    return socialOps.listRoomPhotosPage(this.ctx, groupId, options);
  }

  createDirectPhotoUploadTicket(
    groupId: string,
    pollId: string,
    input: Parameters<DataRepository["createDirectPhotoUploadTicket"]>[2],
  ) {
    return socialOps.createDirectPhotoUploadTicket(this.ctx, groupId, pollId, input);
  }

  commitDirectLunchPhoto(
    groupId: string,
    pollId: string,
    input: Parameters<DataRepository["commitDirectLunchPhoto"]>[2],
  ) {
    return socialOps.commitDirectLunchPhoto(this.ctx, groupId, pollId, input);
  }

  uploadLunchPhoto(
    groupId: string,
    pollId: string,
    input: Parameters<DataRepository["uploadLunchPhoto"]>[2],
  ) {
    return socialOps.uploadLunchPhoto(this.ctx, groupId, pollId, input);
  }

  refreshPhotoSignedUrl(groupId: string, photoId: string) {
    return socialOps.refreshPhotoSignedUrl(this.ctx, groupId, photoId);
  }

  deleteLunchPhoto(groupId: string, photoId: string) {
    return socialOps.deleteLunchPhoto(this.ctx, groupId, photoId);
  }

  togglePhotoLike(groupId: string, photoId: string) {
    return socialOps.togglePhotoLike(this.ctx, groupId, photoId);
  }

  listRoomComments(groupId: string) {
    return socialOps.listRoomComments(this.ctx, groupId);
  }

  listRoomCommentsPage(groupId: string, options?: RoomCommentsPageOptions) {
    return socialOps.listRoomCommentsPage(this.ctx, groupId, options);
  }

  addRoomComment(groupId: string, content: string) {
    return socialOps.addRoomComment(this.ctx, groupId, content);
  }

  deleteRoomComment(groupId: string, commentId: string) {
    return socialOps.deleteRoomComment(this.ctx, groupId, commentId);
  }
}

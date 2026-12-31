import { cache } from "react";
import type {
  CreateContentReportInput,
  CursorPageOptions,
  DataRepository,
  ListLobbyRoomsOptions,
  ListMyGroupsOptions,
  RoomCommentsPageOptions,
} from "./repository";
import * as authOps from "./supabase/auth";
import { SupabaseRepoContext } from "./supabase/context";
import * as roomOps from "./supabase/rooms";
import * as socialOps from "./supabase/social-photos";

export class SupabaseRepository implements DataRepository {
  private readonly ctx = new SupabaseRepoContext();

  registerWithPassword(input: Parameters<DataRepository["registerWithPassword"]>[0]) {
    return authOps.registerWithPassword(this.ctx, input);
  }

  loginWithPassword(email: string, password: string) {
    return authOps.loginWithPassword(this.ctx, email, password);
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
    return roomOps.previewInvite(this.ctx, token);
  }

  joinGroupByInvite(token: string) {
    return roomOps.joinGroupByInvite(this.ctx, token);
  }

  joinGroup(groupId: string, password?: string | null) {
    return roomOps.joinGroup(this.ctx, groupId, password);
  }

  listLobbyRoomsPage(options?: ListLobbyRoomsOptions) {
    return roomOps.listLobbyRoomsPage(this.ctx, options);
  }

  listPublicPhotoFeedPage(options?: CursorPageOptions) {
    return roomOps.listPublicPhotoFeedPage(this.ctx, options);
  }

  listMyGroupSwitcher() {
    return roomOps.listMyGroupSwitcher(this.ctx);
  }

  listMyGroupsPage(options?: ListMyGroupsOptions) {
    return roomOps.listMyGroupsPage(this.ctx, options);
  }

  togglePinGroup(groupId: string, pinned: boolean) {
    return roomOps.togglePinGroup(this.ctx, groupId, pinned);
  }

  readonly getGroupAccessPreview = cache((groupId: string) =>
    this.ctx.getGroupAccessPreview(groupId),
  );

  createGroup(input: Parameters<DataRepository["createGroup"]>[0]) {
    return roomOps.createGroup(this.ctx, input);
  }

  getGroupOverview(groupId: string) {
    return roomOps.getGroupOverview(this.ctx, groupId);
  }

  updateGroup(groupId: string, input: Parameters<DataRepository["updateGroup"]>[1]) {
    return roomOps.updateGroup(this.ctx, groupId, input);
  }

  deleteGroup(groupId: string) {
    return roomOps.deleteGroup(this.ctx, groupId);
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

  readonly getRoomHub = cache((groupId: string) => roomOps.getRoomHub(this.ctx, groupId));

  listRoomPhotosPage(groupId: string, options?: CursorPageOptions) {
    return socialOps.listRoomPhotosPage(this.ctx, groupId, options);
  }

  createDirectPhotoUploadTicket(
    groupId: string,
    input: Parameters<DataRepository["createDirectPhotoUploadTicket"]>[1],
  ) {
    return socialOps.createDirectPhotoUploadTicket(this.ctx, groupId, input);
  }

  abortDirectPhotoUploadTicket(groupId: string, photoId: string) {
    return socialOps.abortDirectPhotoUploadTicket(this.ctx, groupId, photoId);
  }

  commitDirectLunchPhoto(
    groupId: string,
    input: Parameters<DataRepository["commitDirectLunchPhoto"]>[1],
  ) {
    return socialOps.commitDirectLunchPhoto(this.ctx, groupId, input);
  }

  uploadLunchPhoto(
    groupId: string,
    input: Parameters<DataRepository["uploadLunchPhoto"]>[1],
  ) {
    return socialOps.uploadLunchPhoto(this.ctx, groupId, input);
  }

  refreshPhotoSignedUrl(
    groupId: string,
    photoId: string,
    options?: { download?: boolean },
  ) {
    return socialOps.refreshPhotoSignedUrl(this.ctx, groupId, photoId, options);
  }

  deleteLunchPhoto(groupId: string, photoId: string) {
    return socialOps.deleteLunchPhoto(this.ctx, groupId, photoId);
  }

  createContentReport(groupId: string, input: CreateContentReportInput) {
    return socialOps.createContentReport(this.ctx, groupId, input);
  }

  togglePhotoLike(groupId: string, photoId: string) {
    return socialOps.togglePhotoLike(this.ctx, groupId, photoId);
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

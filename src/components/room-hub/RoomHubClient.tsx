"use client";

import { AlertCircle, Bell, Lock, UserPlus, X } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";
import { savePendingAuthAction } from "@/lib/client/pending-auth-action";
import type { ReportTargetType } from "@/lib/domain/reports";
import type { RoomHubPayload } from "@/lib/domain/types";
import { RoomCommentsSection } from "./RoomCommentsSection";
import { RoomHeroCard } from "./RoomHeroCard";
import { RoomPhotoGallery } from "./RoomPhotoGallery";
import { useRoomHubController } from "./useRoomHubController";

const AuthModal = dynamic(
  () => import("@/components/auth/AuthModal").then((m) => m.AuthModal),
  { ssr: false },
);
const PhotoLightbox = dynamic(
  () => import("@/components/photos/PhotoLightbox").then((m) => m.PhotoLightbox),
  { ssr: false },
);
const PhotoUploadSheet = dynamic(
  () => import("@/components/photos/PhotoUploadSheet").then((m) => m.PhotoUploadSheet),
  { ssr: false },
);
const QrCodeModal = dynamic(
  () => import("@/components/ui/QrCodeModal").then((m) => m.QrCodeModal),
  { ssr: false },
);
const ReportContentModal = dynamic(
  () => import("@/components/room-hub/ReportContentModal").then((m) => m.ReportContentModal),
  { ssr: false },
);

interface RoomHubClientProps {
  groupId: string;
  initialData: RoomHubPayload;
}

export function RoomHubClient({ groupId, initialData }: RoomHubClientProps) {
  const {
    state,
    onlineCount,
    loadingMorePhotos,
    photosLoadError,
    loadingOlderComments,
    commentsLoadError,
    uploadOpen,
    setUploadOpen,
    authModalOpen,
    setAuthModalOpen,
    joining,
    commentText,
    setCommentText,
    postingComment,
    deletingCommentId,
    likingPhotoIds,
    inviteBusy,
    inviteCopied,
    qrInviteUrl,
    setQrInviteUrl,
    errorMessage,
    clearError,
    clearLiveNotice,
    setActivePhotoId,
    loadMorePhotos,
    loadOlderComments,
    handleShareInvite,
    handleOpenQr,
    handleJoinClick,
    joinRoomDirectly,
    handleToggleLike,
    handleDeletePhoto,
    handleSubmitComment,
    handleDeleteComment,
    handleUploadedPhoto,
  } = useRoomHubController(groupId, initialData);

  const { data } = state;
  const [reportTarget, setReportTarget] = useState<{
    targetType: ReportTargetType;
    targetId: string;
    targetLabel: string;
  } | null>(null);
  const [reportNotice, setReportNotice] = useState<string | null>(null);

  if (state.roomDeleted) {
    return (
      <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-8 text-center space-y-4">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--status-danger-soft)] text-[var(--status-danger)]">
          <AlertCircle className="h-6 w-6" aria-hidden="true" />
        </div>
        <div className="mx-auto max-w-md space-y-1.5">
          <h2 className="text-lg font-bold text-[var(--ink-primary)]">
            Phòng này đã bị xóa hoặc không còn tồn tại
          </h2>
          <p className="text-sm text-[var(--ink-secondary)]">
            Chủ phòng vừa giải tán phòng này hoặc đường dẫn không còn hiệu lực.
          </p>
        </div>
        <div>
          <Link
            href="/"
            className="inline-flex min-h-11 items-center justify-center rounded-xl bg-[var(--accent-brick-solid)] px-5 text-sm font-semibold text-white hover:bg-[var(--accent-brick-solid-hover)]"
          >
            Quay về sảnh phòng chờ
          </Link>
        </div>
      </section>
    );
  }

  if (state.removedFromRoom) {
    return (
      <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-8 text-center space-y-4">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--accent-brick-soft)] text-[var(--accent-brick)]">
          <Lock className="h-6 w-6" aria-hidden="true" />
        </div>
        <div className="mx-auto max-w-md space-y-1.5">
          <h2 className="text-lg font-bold text-[var(--ink-primary)]">
            Bạn không còn là thành viên của phòng này
          </h2>
          <p className="text-sm text-[var(--ink-secondary)]">
            Bạn đã rời khỏi phòng hoặc được chủ phòng / quản trị viên gỡ khỏi danh sách thành viên.
          </p>
        </div>
        <div>
          <Link
            href="/"
            className="inline-flex min-h-11 items-center justify-center rounded-xl bg-[var(--accent-brick-solid)] px-5 text-sm font-semibold text-white hover:bg-[var(--accent-brick-solid-hover)]"
          >
            Quay về sảnh phòng chờ
          </Link>
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-5">
      <RoomHeroCard
        data={data}
        totalPhotoCount={state.totalPhotoCount}
        onlineCount={onlineCount}
        inviteCopied={inviteCopied}
        inviteBusy={inviteBusy}
        onShareInvite={data.isOwner ? () => void handleShareInvite() : undefined}
        onOpenQr={data.isOwner ? () => void handleOpenQr() : undefined}
      />

      {(errorMessage || state.liveNotice || reportNotice) && (
        <div className="pointer-events-none fixed bottom-20 left-4 right-4 z-40 mx-auto flex max-w-md flex-col items-center gap-2 md:bottom-6">
          {reportNotice && (
            <div
              role="status"
              className="pointer-events-auto flex w-full items-center justify-between gap-2.5 rounded-xl border border-[var(--status-finalized)]/35 bg-[var(--status-finalized-soft)] px-4 py-3 text-sm text-[var(--status-finalized)] shadow-lg"
            >
              <span>{reportNotice}</span>
              <button
                type="button"
                onClick={() => setReportNotice(null)}
                aria-label="Đóng thông báo báo cáo"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg hover:bg-black/10"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}
          {errorMessage && (
            <div
              role="alert"
              className="pointer-events-auto flex w-full items-start justify-between gap-2.5 rounded-xl border border-[var(--status-danger)]/35 bg-[var(--status-danger-soft)] px-4 py-3 text-sm text-[var(--status-danger)] shadow-lg"
            >
              <div className="flex min-w-0 items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="break-words">{errorMessage}</span>
              </div>
              <button
                type="button"
                onClick={clearError}
                aria-label="Đóng thông báo lỗi"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg hover:bg-black/10"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}

          {state.liveNotice && (
            <div
              role="status"
              aria-live="polite"
              className="pointer-events-auto flex items-center gap-1 rounded-full border border-[var(--border-paper)] bg-[var(--bg-surface)] py-1.5 pl-3.5 pr-1.5 text-xs font-semibold text-[var(--ink-primary)] shadow-lg"
            >
              <button
                type="button"
                onClick={() => {
                  const target = document.getElementById(state.liveNotice!.targetId);
                  target?.scrollIntoView({ behavior: "smooth", block: "start" });
                  clearLiveNotice();
                }}
                className="inline-flex items-center gap-1.5 whitespace-nowrap py-0.5 hover:text-[var(--accent-brick)]"
              >
                <Bell className="h-3.5 w-3.5 text-[var(--accent-brick)]" aria-hidden="true" />
                <span>{state.liveNotice.text}</span>
              </button>
              <button
                type="button"
                onClick={clearLiveNotice}
                aria-label="Đóng thông báo cập nhật"
                className="flex h-6 w-6 items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--bg-paper)] hover:text-[var(--ink-primary)]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      )}

      {!data.isMember ? (
        <section className="rounded-2xl border border-[var(--accent-brick)]/30 bg-[var(--bg-surface)] p-6 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--accent-brick-soft)] text-[var(--accent-brick)]">
            <Lock className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="mx-auto max-w-md space-y-1.5">
            <h2 className="text-lg font-bold text-[var(--ink-primary)]">
              Tham gia phòng để xem ảnh, video &amp; bình luận
            </h2>
            <p className="text-sm leading-relaxed text-[var(--ink-secondary)]">
              Khách bên ngoài chỉ xem trước ảnh bìa và thông tin chung. Bấm Tham gia để xem album,
              đăng ảnh/video và trò chuyện cùng nhóm.
            </p>
          </div>
          {data.isExpired ? (
            <div className="inline-flex items-center gap-2 rounded-xl bg-[var(--bg-subtle)] px-4 py-2.5 text-sm font-semibold text-[var(--ink-muted)]">
              Phòng này đã đóng trên sảnh công khai. Bạn cần link mời từ chủ phòng để vào.
            </div>
          ) : (
            <button
              type="button"
              disabled={joining}
              onClick={handleJoinClick}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[var(--accent-brick-solid)] px-6 text-sm font-semibold text-white hover:bg-[var(--accent-brick-solid-hover)] disabled:opacity-60"
            >
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              <span>{joining ? "Đang tham gia..." : "Tham gia phòng ngay"}</span>
            </button>
          )}
        </section>
      ) : (
        <>
          <RoomPhotoGallery
            groupId={groupId}
            photos={data.photos}
            totalCount={state.totalPhotoCount}
            hasMore={state.photosHasMore}
            loadingMore={loadingMorePhotos}
            loadMoreError={photosLoadError}
            canUpload={data.isMember}
            canLike={data.isMember}
            likingPhotoIds={likingPhotoIds}
            onOpenUpload={() => setUploadOpen(true)}
            onSelectPhotoIndex={() => {}}
            onSelectPhotoId={setActivePhotoId}
            onToggleLike={(photoId) => void handleToggleLike(photoId)}
            onLoadMore={() => void loadMorePhotos()}
          />

          <RoomCommentsSection
            comments={data.comments}
            totalCount={state.totalCommentCount}
            hasMoreOlder={state.commentsHasMore}
            loadingOlder={loadingOlderComments}
            loadOlderError={commentsLoadError}
            commentText={commentText}
            postingComment={postingComment}
            deletingCommentId={deletingCommentId}
            onCommentTextChange={setCommentText}
            onSubmitComment={handleSubmitComment}
            onDeleteComment={(commentId) => void handleDeleteComment(commentId)}
            currentUserId={data.viewerId ?? null}
            onReportComment={
              data.isMember
                ? (comment) =>
                    setReportTarget({
                      targetType: "comment",
                      targetId: comment.id,
                      targetLabel: `Bình luận của ${comment.authorName}`,
                    })
                : undefined
            }
            onLoadOlder={() => void loadOlderComments()}
          />
        </>
      )}

      {data.isMember && uploadOpen && (
        <PhotoUploadSheet
          open={uploadOpen}
          groupId={groupId}
          roomName={data.group.name}
          defaultLocationLabel={data.group.meetingLabel}
          defaultLat={data.group.meetingLat}
          defaultLng={data.group.meetingLng}
          onClose={() => setUploadOpen(false)}
          onUploaded={handleUploadedPhoto}
        />
      )}

      {state.activePhotoId !== null && (
        <PhotoLightbox
          photos={data.photos}
          activeIndex={null}
          activePhotoId={state.activePhotoId}
          currentUserId={data.viewerId ?? null}
          onClose={() => setActivePhotoId(null)}
          onChangeIndex={() => {}}
          onChangePhotoId={setActivePhotoId}
          onDelete={handleDeletePhoto}
          onToggleLike={handleToggleLike}
          onReport={
            data.isMember
              ? (photo) =>
                  setReportTarget({
                    targetType: "photo",
                    targetId: photo.id,
                    targetLabel: `${photo.mediaType === "video" ? "Video" : "Ảnh"} của ${photo.uploadedByName}`,
                  })
              : undefined
          }
        />
      )}

      {reportTarget && (
        <ReportContentModal
          open={Boolean(reportTarget)}
          groupId={groupId}
          targetType={reportTarget.targetType}
          targetId={reportTarget.targetId}
          targetLabel={reportTarget.targetLabel}
          onClose={() => setReportTarget(null)}
          onSubmitted={(msg) => setReportNotice(msg)}
        />
      )}

      {qrInviteUrl && (
        <QrCodeModal
          open={Boolean(qrInviteUrl)}
          onClose={() => setQrInviteUrl(null)}
          url={qrInviteUrl}
          roomName={data.group.name}
        />
      )}

      {authModalOpen && (
        <AuthModal
          open={authModalOpen}
          title="Đăng nhập để tham gia phòng"
          onClose={() => setAuthModalOpen(false)}
          onBeforeOAuth={() => {
            savePendingAuthAction({ type: "join_room", groupId, source: "room" });
          }}
          onSuccess={async () => {
            await joinRoomDirectly();
          }}
        />
      )}
    </div>
  );
}

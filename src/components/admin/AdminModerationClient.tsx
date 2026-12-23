"use client";

import {
  AlertTriangle,
  Camera,
  Heart,
  Loader2,
  MessageSquare,
  Search,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { ModalFrame } from "@/components/ui/ModalFrame";
import { useBodyScrollLock } from "@/lib/client/use-body-scroll-lock";
import type {
  AdminModerationCommentItem,
  AdminModerationPhotoItem,
} from "@/lib/data/admin";
import type { PaginatedResult } from "@/lib/domain/types";

function formatVnDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat("vi-VN", {
      timeZone: "Asia/Ho_Chi_Minh",
      dateStyle: "short",
      timeStyle: "short",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function AdminModerationClient({
  initialPhotos,
  initialComments,
  initialTab = "photos",
  initialGroupId = "",
  initialUserId = "",
}: {
  initialPhotos: PaginatedResult<AdminModerationPhotoItem>;
  initialComments: PaginatedResult<AdminModerationCommentItem>;
  initialTab?: "photos" | "comments";
  initialGroupId?: string;
  initialUserId?: string;
}) {
  const [tab, setTab] = useState<"photos" | "comments">(initialTab);
  const [groupIdFilter, setGroupIdFilter] = useState(initialGroupId);
  const [userIdFilter, setUserIdFilter] = useState(initialUserId);

  const [photos, setPhotos] = useState(initialPhotos.items);
  const [photosCursor, setPhotosCursor] = useState(initialPhotos.nextCursor);
  const [photosHasMore, setPhotosHasMore] = useState(initialPhotos.hasMore);
  const [photoQuery, setPhotoQuery] = useState("");
  const [selectedPhotoIds, setSelectedPhotoIds] = useState<string[]>([]);
  const [previewPhoto, setPreviewPhoto] = useState<AdminModerationPhotoItem | null>(null);

  const [comments, setComments] = useState(initialComments.items);
  const [commentsCursor, setCommentsCursor] = useState(initialComments.nextCursor);
  const [commentsHasMore, setCommentsHasMore] = useState(initialComments.hasMore);
  const [commentQuery, setCommentQuery] = useState("");
  const [selectedCommentIds, setSelectedCommentIds] = useState<string[]>([]);

  const [confirmDelete, setConfirmDelete] = useState<{
    kind: "photos" | "comments";
    ids: string[];
  } | null>(null);

  const [loading, setLoading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useBodyScrollLock(Boolean(previewPhoto) || Boolean(confirmDelete));

  async function fetchPhotos(
    q: string,
    cursor?: string | null,
    append = false,
    overrides?: { groupId?: string; userId?: string },
  ) {
    setLoading(true);
    setError(null);
    try {
      const sp = new URLSearchParams();
      if (q.trim()) sp.set("q", q.trim());
      const gid = overrides?.groupId !== undefined ? overrides.groupId : groupIdFilter;
      const uid = overrides?.userId !== undefined ? overrides.userId : userIdFilter;
      if (gid) sp.set("groupId", gid);
      if (uid) sp.set("userId", uid);
      if (cursor) sp.set("cursor", cursor);
      const res = await fetch(`/api/admin/moderation/photos?${sp.toString()}`, {
        cache: "no-store",
      });
      const data = (await res.json().catch(() => ({}))) as Partial<
        PaginatedResult<AdminModerationPhotoItem>
      > & { error?: { message?: string } };
      if (!res.ok) {
        setError(data.error?.message || "Không thể tải danh sách ảnh.");
        return;
      }
      const incoming = Array.isArray(data.items) ? data.items : [];
      setPhotos((prev) => (append ? [...prev, ...incoming] : incoming));
      if (!append) setSelectedPhotoIds([]);
      setPhotosCursor(data.nextCursor ?? null);
      setPhotosHasMore(Boolean(data.hasMore));
    } catch {
      setError("Mất kết nối khi tải ảnh.");
    } finally {
      setLoading(false);
    }
  }

  async function fetchComments(
    q: string,
    cursor?: string | null,
    append = false,
    overrides?: { groupId?: string; userId?: string },
  ) {
    setLoading(true);
    setError(null);
    try {
      const sp = new URLSearchParams();
      if (q.trim()) sp.set("q", q.trim());
      const gid = overrides?.groupId !== undefined ? overrides.groupId : groupIdFilter;
      const uid = overrides?.userId !== undefined ? overrides.userId : userIdFilter;
      if (gid) sp.set("groupId", gid);
      if (uid) sp.set("userId", uid);
      if (cursor) sp.set("cursor", cursor);
      const res = await fetch(`/api/admin/moderation/comments?${sp.toString()}`, {
        cache: "no-store",
      });
      const data = (await res.json().catch(() => ({}))) as Partial<
        PaginatedResult<AdminModerationCommentItem>
      > & { error?: { message?: string } };
      if (!res.ok) {
        setError(data.error?.message || "Không thể tải danh sách bình luận.");
        return;
      }
      const incoming = Array.isArray(data.items) ? data.items : [];
      setComments((prev) => (append ? [...prev, ...incoming] : incoming));
      if (!append) setSelectedCommentIds([]);
      setCommentsCursor(data.nextCursor ?? null);
      setCommentsHasMore(Boolean(data.hasMore));
    } catch {
      setError("Mất kết nối khi tải bình luận.");
    } finally {
      setLoading(false);
    }
  }

  async function handleClearScopeFilters() {
    setGroupIdFilter("");
    setUserIdFilter("");
    await Promise.all([
      fetchPhotos(photoQuery, null, false, { groupId: "", userId: "" }),
      fetchComments(commentQuery, null, false, { groupId: "", userId: "" }),
    ]);
  }

  async function handleDeletePhotos(ids: string[]) {
    if (ids.length === 0) return;
    setDeleting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/moderation/photos", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ photoIds: ids }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        deletedCount?: number;
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(data.error?.message || "Không thể xóa ảnh.");
        return;
      }
      const removed = new Set(ids);
      setPhotos((prev) => prev.filter((p) => !removed.has(p.id)));
      setSelectedPhotoIds((prev) => prev.filter((id) => !removed.has(id)));
      if (previewPhoto && removed.has(previewPhoto.id)) setPreviewPhoto(null);
      setConfirmDelete(null);
      setNotice(`Đã xóa ${data.deletedCount ?? ids.length} ảnh và dọn file R2.`);
    } finally {
      setDeleting(false);
    }
  }

  async function handleDeleteComments(ids: string[]) {
    if (ids.length === 0) return;
    setDeleting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/moderation/comments", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ commentIds: ids }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        deletedCount?: number;
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(data.error?.message || "Không thể xóa bình luận.");
        return;
      }
      const removed = new Set(ids);
      setComments((prev) => prev.filter((c) => !removed.has(c.id)));
      setSelectedCommentIds((prev) => prev.filter((id) => !removed.has(id)));
      setConfirmDelete(null);
      setNotice(`Đã xóa ${data.deletedCount ?? ids.length} bình luận.`);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="space-y-4 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold tracking-[-0.02em]">Kiểm duyệt nội dung</h1>
            <p className="text-xs text-[var(--ink-secondary)]">
              Xóa lẻ hoặc hàng loạt ảnh &amp; bình luận vi phạm trên toàn hệ thống (không cần xóa cả
              phòng).
            </p>
          </div>
          <div className="flex gap-1.5 rounded-xl bg-[var(--bg-paper)] p-1">
            <button
              type="button"
              onClick={() => setTab("photos")}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold ${
                tab === "photos"
                  ? "bg-[var(--ink-primary)] text-[var(--bg-paper)]"
                  : "text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
              }`}
            >
              <Camera className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Ảnh ({photos.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setTab("comments")}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold ${
                tab === "comments"
                  ? "bg-[var(--ink-primary)] text-[var(--bg-paper)]"
                  : "text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
              }`}
            >
              <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Bình luận ({comments.length})</span>
            </button>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (tab === "photos") void fetchPhotos(photoQuery);
            else void fetchComments(commentQuery);
          }}
          className="flex flex-col gap-2 sm:flex-row"
        >
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={tab === "photos" ? photoQuery : commentQuery}
              onChange={(e) =>
                tab === "photos" ? setPhotoQuery(e.target.value) : setCommentQuery(e.target.value)
              }
              placeholder={
                tab === "photos"
                  ? "Tìm theo chú thích hoặc địa điểm..."
                  : "Tìm theo nội dung bình luận..."
              }
              className="min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] pl-9 pr-3 text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-[var(--ink-primary)] px-4 text-sm font-semibold text-[var(--bg-paper)]"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            <span>Lọc</span>
          </button>
        </form>

        {(groupIdFilter || userIdFilter) && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--accent-brick)]/30 bg-[var(--accent-brick-soft)] px-3.5 py-2 text-xs">
            <span className="font-semibold text-[var(--ink-primary)]">
              Đang lọc theo{" "}
              {groupIdFilter ? `phòng (${groupIdFilter.slice(0, 8)}…)` : ""}
              {groupIdFilter && userIdFilter ? " · " : ""}
              {userIdFilter ? `người dùng (${userIdFilter.slice(0, 8)}…)` : ""}
            </span>
            <button
              type="button"
              onClick={() => void handleClearScopeFilters()}
              className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1 font-semibold hover:bg-[var(--bg-subtle)]"
            >
              Bỏ lọc
            </button>
          </div>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] px-4 py-3 text-sm text-[var(--status-danger)]"
        >
          {error}
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="fixed bottom-20 left-4 right-4 z-40 mx-auto flex max-w-lg items-center justify-between gap-2.5 rounded-xl border border-[var(--status-finalized)]/35 bg-[var(--status-finalized-soft)] px-4 py-3 text-sm text-[var(--status-finalized)] shadow-lg md:bottom-6"
        >
          <span>{notice}</span>
          <button
            type="button"
            aria-label="Đóng thông báo"
            onClick={() => setNotice(null)}
            className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-black/10"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {tab === "photos" ? (
        <div className="space-y-4">
          {selectedPhotoIds.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--accent-brick)]/30 bg-[var(--accent-brick-soft)] px-4 py-3 text-sm">
              <span className="font-semibold">Đã chọn {selectedPhotoIds.length} ảnh</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedPhotoIds([])}
                  className="min-h-9 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-semibold"
                >
                  Bỏ chọn
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() =>
                    setConfirmDelete({ kind: "photos", ids: [...selectedPhotoIds] })
                  }
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-[var(--status-danger-solid)] px-3.5 text-xs font-semibold text-white"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Xóa {selectedPhotoIds.length} ảnh</span>
                </button>
              </div>
            </div>
          )}

          {photos.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--border-paper)] bg-[var(--bg-surface)] px-4 py-10 text-center text-sm text-[var(--ink-muted)]">
              Chưa có ảnh nào khớp bộ lọc.
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {photos.map((p) => {
                const selected = selectedPhotoIds.includes(p.id);
                return (
                  <div
                    key={p.id}
                    className={`overflow-hidden rounded-2xl border bg-[var(--bg-surface)] ${
                      selected ? "border-[var(--accent-brick)]" : "border-[var(--border-paper)]"
                    }`}
                  >
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setPreviewPhoto(p)}
                        className="block w-full text-left"
                      >
                        <img
                          src={p.thumbnailUrl || p.signedUrl}
                          alt={p.caption || "Ảnh kiểm duyệt"}
                          className="aspect-square w-full object-cover"
                        />
                      </button>
                      <input
                        type="checkbox"
                        aria-label="Chọn ảnh"
                        checked={selected}
                        onChange={() =>
                          setSelectedPhotoIds((prev) =>
                            prev.includes(p.id) ? prev.filter((x) => x !== p.id) : [...prev, p.id],
                          )
                        }
                        className="absolute left-2.5 top-2.5 h-5 w-5 accent-[var(--accent-brick)]"
                      />
                    </div>
                    <div className="space-y-1.5 p-2.5 text-xs">
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate font-semibold">{p.uploadedByName}</span>
                        <span className="inline-flex shrink-0 items-center gap-0.5 text-[var(--ink-muted)] tabular-nums">
                          <Heart className="h-3 w-3" aria-hidden="true" />
                          {p.likeCount}
                        </span>
                      </div>
                      <Link
                        href={`/admin/rooms/${p.groupId}`}
                        className="block truncate text-[11px] font-medium text-[var(--accent-brick)] hover:underline"
                      >
                        {p.groupName}
                      </Link>
                      {p.caption && (
                        <p className="line-clamp-1 text-[11px] text-[var(--ink-secondary)]">
                          {p.caption}
                        </p>
                      )}
                      <div className="flex items-center justify-between pt-1">
                        <span className="text-[10px] tabular-nums text-[var(--ink-muted)]">
                          {formatVnDateTime(p.createdAt)}
                        </span>
                        <button
                          type="button"
                          disabled={deleting}
                          aria-label="Xóa ảnh"
                          onClick={() => setConfirmDelete({ kind: "photos", ids: [p.id] })}
                          className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--status-danger-soft)] text-[var(--status-danger)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {photosHasMore && (
            <div className="text-center">
              <button
                type="button"
                disabled={loading}
                onClick={() => void fetchPhotos(photoQuery, photosCursor, true)}
                className="min-h-11 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-5 text-sm font-semibold"
              >
                Tải thêm ảnh
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {selectedCommentIds.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--accent-brick)]/30 bg-[var(--accent-brick-soft)] px-4 py-3 text-sm">
              <span className="font-semibold">
                Đã chọn {selectedCommentIds.length} bình luận
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedCommentIds([])}
                  className="min-h-9 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-semibold"
                >
                  Bỏ chọn
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() =>
                    setConfirmDelete({ kind: "comments", ids: [...selectedCommentIds] })
                  }
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-[var(--status-danger-solid)] px-3.5 text-xs font-semibold text-white"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Xóa {selectedCommentIds.length} bình luận</span>
                </button>
              </div>
            </div>
          )}

          {comments.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--border-paper)] bg-[var(--bg-surface)] px-4 py-10 text-center text-sm text-[var(--ink-muted)]">
              Chưa có bình luận nào khớp bộ lọc.
            </div>
          ) : (
            <ul className="space-y-2.5">
              {comments.map((c) => {
                const selected = selectedCommentIds.includes(c.id);
                return (
                  <li
                    key={c.id}
                    className={`flex items-start gap-3 rounded-2xl border bg-[var(--bg-surface)] p-4 ${
                      selected ? "border-[var(--accent-brick)]" : "border-[var(--border-paper)]"
                    }`}
                  >
                    <input
                      type="checkbox"
                      aria-label="Chọn bình luận"
                      checked={selected}
                      onChange={() =>
                        setSelectedCommentIds((prev) =>
                          prev.includes(c.id) ? prev.filter((x) => x !== c.id) : [...prev, c.id],
                        )
                      }
                      className="mt-1 h-4 w-4 shrink-0 accent-[var(--accent-brick)]"
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <strong className="font-semibold text-[var(--ink-primary)]">
                          {c.authorName}
                        </strong>
                        <span className="text-[var(--ink-muted)]">{c.authorEmail}</span>
                        <span className="text-[var(--ink-muted)]">·</span>
                        <Link
                          href={`/admin/rooms/${c.groupId}`}
                          className="font-semibold text-[var(--accent-brick)] hover:underline"
                        >
                          {c.groupName}
                        </Link>
                      </div>
                      <p className="break-words text-sm text-[var(--ink-primary)]">{c.content}</p>
                      <p className="text-[11px] tabular-nums text-[var(--ink-muted)]">
                        {formatVnDateTime(c.createdAt)}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={deleting}
                      aria-label="Xóa bình luận"
                      onClick={() => setConfirmDelete({ kind: "comments", ids: [c.id] })}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--status-danger-soft)] text-[var(--status-danger)]"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {commentsHasMore && (
            <div className="text-center">
              <button
                type="button"
                disabled={loading}
                onClick={() => void fetchComments(commentQuery, commentsCursor, true)}
                className="min-h-11 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-5 text-sm font-semibold"
              >
                Tải thêm bình luận
              </button>
            </div>
          )}
        </div>
      )}

      {previewPhoto && (
        <ModalFrame
          titleId="admin-photo-preview-title"
          size="lg"
          onClose={() => setPreviewPhoto(null)}
        >
          <div className="flex shrink-0 items-center justify-between border-b border-[var(--border-paper)] px-5 py-3.5">
            <h2 id="admin-photo-preview-title" className="truncate text-base font-bold">
              Ảnh của {previewPhoto.uploadedByName}
            </h2>
            <button
              type="button"
              onClick={() => setPreviewPhoto(null)}
              aria-label="Đóng"
              className="flex h-10 w-10 items-center justify-center rounded-xl text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-5 text-center">
            <img
              src={previewPhoto.signedUrl || previewPhoto.thumbnailUrl}
              alt={previewPhoto.caption || "Ảnh kiểm duyệt"}
              className="mx-auto max-h-[60dvh] rounded-xl object-contain"
            />
            {previewPhoto.caption && (
              <p className="text-sm text-[var(--ink-primary)]">{previewPhoto.caption}</p>
            )}
            <div className="flex flex-wrap items-center justify-center gap-3 text-xs text-[var(--ink-muted)]">
              <span>Phòng: {previewPhoto.groupName}</span>
              <span>{(previewPhoto.sizeBytes / 1024).toFixed(0)} KB</span>
              <span>{formatVnDateTime(previewPhoto.createdAt)}</span>
            </div>
            <div className="pt-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmDelete({ kind: "photos", ids: [previewPhoto.id] })}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--status-danger-solid)] px-4 text-xs font-semibold text-white"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Xóa vĩnh viễn ảnh này</span>
              </button>
            </div>
          </div>
        </ModalFrame>
      )}

      {confirmDelete && (
        <ModalFrame
          titleId="admin-mod-delete-title"
          size="md"
          onClose={() => setConfirmDelete(null)}
          disableDismiss={deleting}
        >
          <div className="flex shrink-0 items-center justify-between border-b border-[var(--border-paper)] px-5 py-4">
            <h2 id="admin-mod-delete-title" className="text-base font-bold">
              {confirmDelete.kind === "photos"
                ? `Xóa ${confirmDelete.ids.length} ảnh?`
                : `Xóa ${confirmDelete.ids.length} bình luận?`}
            </h2>
            <button
              type="button"
              disabled={deleting}
              onClick={() => setConfirmDelete(null)}
              aria-label="Đóng"
              className="flex h-10 w-10 items-center justify-center rounded-xl text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          <div className="space-y-4 p-5 text-sm">
            <div className="flex items-start gap-2.5 rounded-xl border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] p-3 text-xs text-[var(--status-danger)]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p>
                {confirmDelete.kind === "photos"
                  ? `Xóa vĩnh viễn ${confirmDelete.ids.length} ảnh đã chọn cùng file gốc & thumbnail trên Cloudflare R2.`
                  : `Xóa vĩnh viễn ${confirmDelete.ids.length} bình luận đã chọn khỏi hệ thống.`}
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmDelete(null)}
                className="min-h-10 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-4 text-xs font-semibold"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => {
                  if (confirmDelete.kind === "photos") {
                    void handleDeletePhotos(confirmDelete.ids);
                  } else {
                    void handleDeleteComments(confirmDelete.ids);
                  }
                }}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--status-danger-solid)] px-4 text-xs font-semibold text-white"
              >
                {deleting && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                <span>{deleting ? "Đang xóa…" : "Xác nhận xóa"}</span>
              </button>
            </div>
          </div>
        </ModalFrame>
      )}
    </div>
  );
}


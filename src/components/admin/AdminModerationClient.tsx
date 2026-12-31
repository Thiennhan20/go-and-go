"use client";

import {
  AlertTriangle,
  Camera,
  Film,
  Flag,
  Heart,
  Loader2,
  MessageSquare,
  Play,
  RotateCcw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { AdminReportsTab } from "@/components/admin/AdminReportsTab";
import { ModalFrame } from "@/components/ui/ModalFrame";
import { mergeUniqueById } from "@/lib/client/pagination";
import { useAbortableRequest } from "@/lib/client/use-abortable-request";
import { useBodyScrollLock } from "@/lib/client/use-body-scroll-lock";
import type {
  AdminModerationCommentItem,
  AdminModerationPhotoItem,
  AdminModerationStatusFilter,
  AdminReportsPageResult,
} from "@/lib/data/admin";
import { formatMediaDuration, formatMediaSize, type MediaKind } from "@/lib/domain/media";
import type { PaginatedResult } from "@/lib/domain/types";
import type { AdminRole } from "@/lib/security/admin-auth";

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
  initialReports,
  adminRole,
  initialTab = "photos",
  initialStatus = "active",
  initialGroupId = "",
  initialUserId = "",
}: {
  initialPhotos: PaginatedResult<AdminModerationPhotoItem>;
  initialComments: PaginatedResult<AdminModerationCommentItem>;
  initialReports: AdminReportsPageResult;
  adminRole: AdminRole;
  initialTab?: "photos" | "comments" | "reports";
  initialStatus?: AdminModerationStatusFilter;
  initialGroupId?: string;
  initialUserId?: string;
}) {
  const isSuperAdmin = adminRole === "super_admin";
  const [tab, setTab] = useState<"photos" | "comments" | "reports">(initialTab);
  const [openReportsCount, setOpenReportsCount] = useState<number>(initialReports.openCount);
  const [mediaTypeFilter, setMediaTypeFilter] = useState<"all" | MediaKind>("all");
  const [statusFilter, setStatusFilter] = useState<AdminModerationStatusFilter>(initialStatus);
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
    permanent: boolean;
  } | null>(null);

  const [loadingPhotos, setLoadingPhotos] = useState(false);
  const [loadingComments, setLoadingComments] = useState(false);
  const loading = loadingPhotos || loadingComments;
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const photosReq = useAbortableRequest();
  const commentsReq = useAbortableRequest();
  useBodyScrollLock(Boolean(previewPhoto) || Boolean(confirmDelete));

  async function fetchPhotos(
    q: string,
    cursor?: string | null,
    append = false,
    overrides?: {
      groupId?: string;
      userId?: string;
      status?: AdminModerationStatusFilter;
      mediaType?: "all" | MediaKind;
    },
  ) {
    const reqState = photosReq.begin();
    setLoadingPhotos(true);
    setError(null);
    try {
      const sp = new URLSearchParams();
      if (q.trim()) sp.set("q", q.trim());
      const gid = overrides?.groupId !== undefined ? overrides.groupId : groupIdFilter;
      const uid = overrides?.userId !== undefined ? overrides.userId : userIdFilter;
      const st = overrides?.status !== undefined ? overrides.status : statusFilter;
      const mt = overrides?.mediaType !== undefined ? overrides.mediaType : mediaTypeFilter;
      sp.set("status", st);
      if (mt !== "all") sp.set("mediaType", mt);
      if (gid) sp.set("groupId", gid);
      if (uid) sp.set("userId", uid);
      if (cursor) sp.set("cursor", cursor);
      const res = await fetch(`/api/admin/moderation/photos?${sp.toString()}`, {
        cache: "no-store",
        signal: reqState.signal,
      });
      const data = (await res.json().catch(() => ({}))) as Partial<
        PaginatedResult<AdminModerationPhotoItem>
      > & { error?: { message?: string } };
      if (!reqState.isLatest()) return;
      if (!res.ok) {
        setError(data.error?.message || "Không thể tải danh sách ảnh.");
        return;
      }
      const incoming = Array.isArray(data.items) ? data.items : [];
      setPhotos((prev) => (append ? mergeUniqueById(prev, incoming, (p) => p.id) : incoming));
      if (!append) setSelectedPhotoIds([]);
      setPhotosCursor(data.nextCursor ?? null);
      setPhotosHasMore(Boolean(data.hasMore));
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (reqState.isLatest()) setError("Mất kết nối khi tải ảnh.");
    } finally {
      reqState.finish();
      if (reqState.isLatest()) setLoadingPhotos(false);
    }
  }

  async function fetchComments(
    q: string,
    cursor?: string | null,
    append = false,
    overrides?: { groupId?: string; userId?: string; status?: AdminModerationStatusFilter },
  ) {
    const reqState = commentsReq.begin();
    setLoadingComments(true);
    setError(null);
    try {
      const sp = new URLSearchParams();
      if (q.trim()) sp.set("q", q.trim());
      const gid = overrides?.groupId !== undefined ? overrides.groupId : groupIdFilter;
      const uid = overrides?.userId !== undefined ? overrides.userId : userIdFilter;
      const st = overrides?.status !== undefined ? overrides.status : statusFilter;
      sp.set("status", st);
      if (gid) sp.set("groupId", gid);
      if (uid) sp.set("userId", uid);
      if (cursor) sp.set("cursor", cursor);
      const res = await fetch(`/api/admin/moderation/comments?${sp.toString()}`, {
        cache: "no-store",
        signal: reqState.signal,
      });
      const data = (await res.json().catch(() => ({}))) as Partial<
        PaginatedResult<AdminModerationCommentItem>
      > & { error?: { message?: string } };
      if (!reqState.isLatest()) return;
      if (!res.ok) {
        setError(data.error?.message || "Không thể tải danh sách bình luận.");
        return;
      }
      const incoming = Array.isArray(data.items) ? data.items : [];
      setComments((prev) => (append ? mergeUniqueById(prev, incoming, (c) => c.id) : incoming));
      if (!append) setSelectedCommentIds([]);
      setCommentsCursor(data.nextCursor ?? null);
      setCommentsHasMore(Boolean(data.hasMore));
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (reqState.isLatest()) setError("Mất kết nối khi tải bình luận.");
    } finally {
      reqState.finish();
      if (reqState.isLatest()) setLoadingComments(false);
    }
  }

  async function handleStatusChange(nextStatus: AdminModerationStatusFilter) {
    setStatusFilter(nextStatus);
    await Promise.all([
      fetchPhotos(photoQuery, null, false, { status: nextStatus }),
      fetchComments(commentQuery, null, false, { status: nextStatus }),
    ]);
  }

  async function handleClearScopeFilters() {
    setGroupIdFilter("");
    setUserIdFilter("");
    await Promise.all([
      fetchPhotos(photoQuery, null, false, { groupId: "", userId: "" }),
      fetchComments(commentQuery, null, false, { groupId: "", userId: "" }),
    ]);
  }

  async function handleDeletePhotos(ids: string[], permanent: boolean) {
    if (ids.length === 0) return;
    setDeleting(true);
    setError(null);
    setModalError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/moderation/photos", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ photoIds: ids, permanent }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        deletedCount?: number;
        error?: { message?: string };
      };
      if (!res.ok) {
        const msg = data.error?.message || "Không thể xóa ảnh.";
        setError(msg);
        setModalError(msg);
        return;
      }
      const removed = new Set(ids);
      if (permanent || statusFilter === "active") {
        setPhotos((prev) => prev.filter((p) => !removed.has(p.id)));
      } else {
        const nowIso = new Date().toISOString();
        setPhotos((prev) =>
          prev.map((p) => (removed.has(p.id) ? { ...p, isDeleted: true, deletedAt: nowIso } : p)),
        );
      }
      setSelectedPhotoIds((prev) => prev.filter((id) => !removed.has(id)));
      if (previewPhoto && removed.has(previewPhoto.id)) setPreviewPhoto(null);
      setConfirmDelete(null);
      setNotice(
        permanent
          ? `Đã xóa vĩnh viễn ${data.deletedCount ?? ids.length} ảnh và dọn file R2.`
          : `Đã đưa ${data.deletedCount ?? ids.length} ảnh vào thùng rác.`,
      );
    } catch {
      const msg = "Mất kết nối khi xóa ảnh. Vui lòng thử lại.";
      setError(msg);
      setModalError(msg);
    } finally {
      setDeleting(false);
    }
  }

  async function handleRestorePhotos(ids: string[]) {
    if (ids.length === 0) return;
    setDeleting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/moderation/photos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "restore", photoIds: ids }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        restoredCount?: number;
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(data.error?.message || "Không thể khôi phục ảnh.");
        return;
      }
      const restored = new Set(ids);
      if (statusFilter === "deleted") {
        setPhotos((prev) => prev.filter((p) => !restored.has(p.id)));
      } else {
        setPhotos((prev) =>
          prev.map((p) =>
            restored.has(p.id) ? { ...p, isDeleted: false, deletedAt: null, deletedBy: null } : p,
          ),
        );
      }
      setSelectedPhotoIds((prev) => prev.filter((id) => !restored.has(id)));
      if (previewPhoto && restored.has(previewPhoto.id)) setPreviewPhoto(null);
      setNotice(`Đã khôi phục ${data.restoredCount ?? ids.length} ảnh.`);
    } catch {
      setError("Mất kết nối khi khôi phục ảnh. Vui lòng thử lại.");
    } finally {
      setDeleting(false);
    }
  }

  async function handleDeleteComments(ids: string[], permanent: boolean) {
    if (ids.length === 0) return;
    setDeleting(true);
    setError(null);
    setModalError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/moderation/comments", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ commentIds: ids, permanent }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        deletedCount?: number;
        error?: { message?: string };
      };
      if (!res.ok) {
        const msg = data.error?.message || "Không thể xóa bình luận.";
        setError(msg);
        setModalError(msg);
        return;
      }
      const removed = new Set(ids);
      if (permanent || statusFilter === "active") {
        setComments((prev) => prev.filter((c) => !removed.has(c.id)));
      } else {
        const nowIso = new Date().toISOString();
        setComments((prev) =>
          prev.map((c) => (removed.has(c.id) ? { ...c, isDeleted: true, deletedAt: nowIso } : c)),
        );
      }
      setSelectedCommentIds((prev) => prev.filter((id) => !removed.has(id)));
      setConfirmDelete(null);
      setNotice(
        permanent
          ? `Đã xóa vĩnh viễn ${data.deletedCount ?? ids.length} bình luận.`
          : `Đã đưa ${data.deletedCount ?? ids.length} bình luận vào thùng rác.`,
      );
    } catch {
      const msg = "Mất kết nối khi xóa bình luận. Vui lòng thử lại.";
      setError(msg);
      setModalError(msg);
    } finally {
      setDeleting(false);
    }
  }

  async function handleRestoreComments(ids: string[]) {
    if (ids.length === 0) return;
    setDeleting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/moderation/comments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "restore", commentIds: ids }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        restoredCount?: number;
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(data.error?.message || "Không thể khôi phục bình luận.");
        return;
      }
      const restored = new Set(ids);
      if (statusFilter === "deleted") {
        setComments((prev) => prev.filter((c) => !restored.has(c.id)));
      } else {
        setComments((prev) =>
          prev.map((c) =>
            restored.has(c.id) ? { ...c, isDeleted: false, deletedAt: null, deletedBy: null } : c,
          ),
        );
      }
      setSelectedCommentIds((prev) => prev.filter((id) => !restored.has(id)));
      setNotice(`Đã khôi phục ${data.restoredCount ?? ids.length} bình luận.`);
    } catch {
      setError("Mất kết nối khi khôi phục bình luận. Vui lòng thử lại.");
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
              Ảnh &amp; bình luận bị xóa sẽ vào Thùng rác (xóa mềm). Chỉ Super Admin mới xóa vĩnh
              viễn và dọn R2.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5 rounded-xl bg-[var(--bg-paper)] p-1">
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
              <span>Ảnh / Video ({photos.length})</span>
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
            <button
              type="button"
              onClick={() => setTab("reports")}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold ${
                tab === "reports"
                  ? "bg-amber-600 text-white"
                  : "text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
              }`}
            >
              <Flag className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Báo cáo</span>
              {openReportsCount > 0 && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                    tab === "reports"
                      ? "bg-white/25 text-white"
                      : "bg-amber-500/20 text-amber-700 dark:text-amber-300"
                  }`}
                >
                  {openReportsCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {tab !== "reports" && (
          <>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ["active", "Đang hiển thị"],
                ["deleted", "Thùng rác (Đã xóa)"],
                ["all", "Tất cả"],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                aria-pressed={statusFilter === val}
                onClick={() => void handleStatusChange(val)}
                className={`min-h-9 rounded-full px-3 transition-colors ${
                  statusFilter === val
                    ? val === "deleted"
                      ? "bg-[var(--status-danger-solid)] text-white"
                      : "bg-[var(--accent-brick-solid)] text-white"
                    : "border border-[var(--border-paper)] bg-[var(--bg-paper)] text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === "photos" && (
            <div className="flex flex-wrap items-center gap-1 rounded-xl bg-[var(--bg-paper)] p-1">
              {(
                [
                  ["all", "Tất cả"],
                  ["image", "Chỉ ảnh"],
                  ["video", "Chỉ video"],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  aria-pressed={mediaTypeFilter === val}
                  onClick={() => {
                    setMediaTypeFilter(val);
                    void fetchPhotos(photoQuery, null, false, { mediaType: val });
                  }}
                  className={`min-h-8 rounded-lg px-2.5 text-[11px] font-semibold transition-colors ${
                    mediaTypeFilter === val
                      ? "bg-[var(--ink-primary)] text-[var(--bg-paper)]"
                      : "text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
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
          </>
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

      {tab === "reports" ? (
        <AdminReportsTab
          initialReports={initialReports}
          formatVnDateTime={formatVnDateTime}
          onNotice={(msg) => setNotice(msg)}
          onError={(msg) => setError(msg)}
          onOpenCountChange={(count) => setOpenReportsCount(count)}
        />
      ) : tab === "photos" ? (
        <div className="space-y-4">
          {selectedPhotoIds.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--accent-brick)]/30 bg-[var(--accent-brick-soft)] px-4 py-3 text-sm">
              <span className="font-semibold">Đã chọn {selectedPhotoIds.length} ảnh</span>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedPhotoIds([])}
                  className="min-h-9 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-semibold"
                >
                  Bỏ chọn
                </button>
                {statusFilter === "deleted" ? (
                  <>
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() => void handleRestorePhotos([...selectedPhotoIds])}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-[var(--status-finalized-solid)] px-3.5 text-xs font-semibold text-white"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Khôi phục {selectedPhotoIds.length}</span>
                    </button>
                    {isSuperAdmin && (
                      <button
                        type="button"
                        disabled={deleting}
                        onClick={() =>
                          setConfirmDelete({
                            kind: "photos",
                            ids: [...selectedPhotoIds],
                            permanent: true,
                          })
                        }
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-[var(--status-danger-solid)] px-3.5 text-xs font-semibold text-white"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Xóa vĩnh viễn {selectedPhotoIds.length}</span>
                      </button>
                    )}
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() =>
                      setConfirmDelete({
                        kind: "photos",
                        ids: [...selectedPhotoIds],
                        permanent: false,
                      })
                    }
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-[var(--status-danger-solid)] px-3.5 text-xs font-semibold text-white"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Đưa {selectedPhotoIds.length} vào thùng rác</span>
                  </button>
                )}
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
                      selected
                        ? "border-[var(--accent-brick)]"
                        : p.isDeleted
                          ? "border-[var(--status-danger)]/35"
                          : "border-[var(--border-paper)]"
                    }`}
                  >
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setPreviewPhoto(p)}
                        className="relative block w-full text-left"
                      >
                        {p.mediaType === "video" && !p.thumbnailUrl ? (
                          <div
                            className={`flex aspect-square w-full flex-col items-center justify-center gap-1.5 bg-zinc-900 text-white ${p.isDeleted ? "grayscale" : ""}`}
                          >
                            <Play className="h-7 w-7 fill-current opacity-85" aria-hidden="true" />
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold opacity-85">
                              <Film className="h-3 w-3" aria-hidden="true" />
                              <span>Video</span>
                            </span>
                          </div>
                        ) : (
                          <>
                            <img
                              src={p.thumbnailUrl || p.signedUrl}
                              alt={p.caption || (p.mediaType === "video" ? "Video kiểm duyệt" : "Ảnh kiểm duyệt")}
                              className={`aspect-square w-full object-cover ${p.isDeleted ? "grayscale" : ""}`}
                            />
                            {p.mediaType === "video" && (
                              <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25">
                                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-black/65 text-white">
                                  <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
                                </span>
                              </span>
                            )}
                          </>
                        )}
                      </button>
                      <input
                        type="checkbox"
                        aria-label="Chọn ảnh"
                        checked={selected}
                        onChange={() =>
                          setSelectedPhotoIds((prev) => {
                            if (prev.includes(p.id)) return prev.filter((x) => x !== p.id);
                            if (prev.length >= 60) {
                              setError("Chỉ có thể chọn tối đa 60 ảnh mỗi lượt.");
                              return prev;
                            }
                            return [...prev, p.id];
                          })
                        }
                        className="absolute left-2.5 top-2.5 h-5 w-5 accent-[var(--accent-brick)]"
                      />
                      {p.mediaType === "video" && (
                        <span className="pointer-events-none absolute bottom-2 right-2 rounded-md bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-white">
                          {formatMediaDuration(p.durationSeconds) || "Video"}
                        </span>
                      )}
                      <div className="absolute bottom-2 left-2 flex flex-wrap gap-1">
                        {p.isDeleted && (
                          <span className="rounded-full bg-[var(--status-danger-solid)] px-2 py-0.5 text-[10px] font-semibold text-white">
                            Đã xóa mềm
                          </span>
                        )}
                        {p.isGroupDeleted && (
                          <span className="rounded-full bg-[var(--ink-primary)]/85 px-2 py-0.5 text-[10px] font-semibold text-[var(--bg-paper)]">
                            Phòng đã xóa
                          </span>
                        )}
                      </div>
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
                        <div className="flex items-center gap-1">
                          {p.isDeleted ? (
                            <>
                              <button
                                type="button"
                                disabled={deleting}
                                aria-label="Khôi phục ảnh"
                                onClick={() => void handleRestorePhotos([p.id])}
                                className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--status-finalized-soft)] text-[var(--status-finalized)]"
                              >
                                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                              {isSuperAdmin && (
                                <button
                                  type="button"
                                  disabled={deleting}
                                  aria-label="Xóa vĩnh viễn ảnh"
                                  onClick={() =>
                                    setConfirmDelete({
                                      kind: "photos",
                                      ids: [p.id],
                                      permanent: true,
                                    })
                                  }
                                  className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--status-danger-solid)] text-white"
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              )}
                            </>
                          ) : (
                            <button
                              type="button"
                              disabled={deleting}
                              aria-label="Đưa ảnh vào thùng rác"
                              onClick={() =>
                                setConfirmDelete({
                                  kind: "photos",
                                  ids: [p.id],
                                  permanent: false,
                                })
                              }
                              className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--status-danger-soft)] text-[var(--status-danger)]"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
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
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedCommentIds([])}
                  className="min-h-9 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-semibold"
                >
                  Bỏ chọn
                </button>
                {statusFilter === "deleted" ? (
                  <>
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() => void handleRestoreComments([...selectedCommentIds])}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-[var(--status-finalized-solid)] px-3.5 text-xs font-semibold text-white"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Khôi phục {selectedCommentIds.length}</span>
                    </button>
                    {isSuperAdmin && (
                      <button
                        type="button"
                        disabled={deleting}
                        onClick={() =>
                          setConfirmDelete({
                            kind: "comments",
                            ids: [...selectedCommentIds],
                            permanent: true,
                          })
                        }
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-[var(--status-danger-solid)] px-3.5 text-xs font-semibold text-white"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Xóa vĩnh viễn {selectedCommentIds.length}</span>
                      </button>
                    )}
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() =>
                      setConfirmDelete({
                        kind: "comments",
                        ids: [...selectedCommentIds],
                        permanent: false,
                      })
                    }
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-[var(--status-danger-solid)] px-3.5 text-xs font-semibold text-white"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Đưa {selectedCommentIds.length} vào thùng rác</span>
                  </button>
                )}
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
                      selected
                        ? "border-[var(--accent-brick)]"
                        : c.isDeleted
                          ? "border-[var(--status-danger)]/35"
                          : "border-[var(--border-paper)]"
                    }`}
                  >
                    <input
                      type="checkbox"
                      aria-label="Chọn bình luận"
                      checked={selected}
                      onChange={() =>
                        setSelectedCommentIds((prev) => {
                          if (prev.includes(c.id)) return prev.filter((x) => x !== c.id);
                          if (prev.length >= 80) {
                            setError("Chỉ có thể chọn tối đa 80 bình luận mỗi lượt.");
                            return prev;
                          }
                          return [...prev, c.id];
                        })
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
                        {c.isDeleted && (
                          <span className="rounded-full bg-[var(--status-danger-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--status-danger)]">
                            Đã xóa mềm
                          </span>
                        )}
                        {c.isGroupDeleted && (
                          <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[10px] font-semibold text-[var(--ink-secondary)]">
                            Phòng đã xóa
                          </span>
                        )}
                      </div>
                      <p className="break-words text-sm text-[var(--ink-primary)]">{c.content}</p>
                      <p className="text-[11px] tabular-nums text-[var(--ink-muted)]">
                        {formatVnDateTime(c.createdAt)}
                        {c.isDeleted && c.deletedAt
                          ? ` · Xóa lúc ${formatVnDateTime(c.deletedAt)}${c.deletedByName ? ` bởi ${c.deletedByName}` : ""}`
                          : ""}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {c.isDeleted ? (
                        <>
                          <button
                            type="button"
                            disabled={deleting}
                            aria-label="Khôi phục bình luận"
                            onClick={() => void handleRestoreComments([c.id])}
                            className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--status-finalized-soft)] text-[var(--status-finalized)]"
                          >
                            <RotateCcw className="h-4 w-4" aria-hidden="true" />
                          </button>
                          {isSuperAdmin && (
                            <button
                              type="button"
                              disabled={deleting}
                              aria-label="Xóa vĩnh viễn bình luận"
                              onClick={() =>
                                setConfirmDelete({
                                  kind: "comments",
                                  ids: [c.id],
                                  permanent: true,
                                })
                              }
                              className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--status-danger-solid)] text-white"
                            >
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                            </button>
                          )}
                        </>
                      ) : (
                        <button
                          type="button"
                          disabled={deleting}
                          aria-label="Đưa bình luận vào thùng rác"
                          onClick={() =>
                            setConfirmDelete({
                              kind: "comments",
                              ids: [c.id],
                              permanent: false,
                            })
                          }
                          className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--status-danger-soft)] text-[var(--status-danger)]"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                    </div>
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
            {previewPhoto.mediaType === "video" ? (
              <video
                src={previewPhoto.signedUrl}
                poster={previewPhoto.thumbnailUrl || undefined}
                controls
                playsInline
                preload="metadata"
                className="mx-auto max-h-[60dvh] w-full rounded-xl bg-black object-contain"
              />
            ) : (
              <img
                src={previewPhoto.signedUrl || previewPhoto.thumbnailUrl}
                alt={previewPhoto.caption || "Ảnh kiểm duyệt"}
                className="mx-auto max-h-[60dvh] rounded-xl object-contain"
              />
            )}
            {previewPhoto.caption && (
              <p className="text-sm text-[var(--ink-primary)]">{previewPhoto.caption}</p>
            )}
            <div className="flex flex-wrap items-center justify-center gap-3 text-xs text-[var(--ink-muted)]">
              <span>Phòng: {previewPhoto.groupName}</span>
              <span>{formatMediaSize(previewPhoto.sizeBytes)}</span>
              <span>{formatVnDateTime(previewPhoto.createdAt)}</span>
            </div>
            <div className="flex flex-wrap justify-center gap-2 pt-2">
              {previewPhoto.isDeleted ? (
                <>
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => void handleRestorePhotos([previewPhoto.id])}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--status-finalized-solid)] px-4 text-xs font-semibold text-white"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Khôi phục ảnh</span>
                  </button>
                  {isSuperAdmin && (
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() =>
                        setConfirmDelete({
                          kind: "photos",
                          ids: [previewPhoto.id],
                          permanent: true,
                        })
                      }
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--status-danger-solid)] px-4 text-xs font-semibold text-white"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Xóa vĩnh viễn ảnh</span>
                    </button>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() =>
                    setConfirmDelete({
                      kind: "photos",
                      ids: [previewPhoto.id],
                      permanent: false,
                    })
                  }
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--status-danger-solid)] px-4 text-xs font-semibold text-white"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Đưa ảnh vào thùng rác</span>
                </button>
              )}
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
              {confirmDelete.permanent
                ? confirmDelete.kind === "photos"
                  ? `Xóa vĩnh viễn ${confirmDelete.ids.length} ảnh?`
                  : `Xóa vĩnh viễn ${confirmDelete.ids.length} bình luận?`
                : confirmDelete.kind === "photos"
                  ? `Đưa ${confirmDelete.ids.length} ảnh vào thùng rác?`
                  : `Đưa ${confirmDelete.ids.length} bình luận vào thùng rác?`}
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
                {confirmDelete.permanent
                  ? confirmDelete.kind === "photos"
                    ? `Xóa vĩnh viễn ${confirmDelete.ids.length} ảnh đã chọn cùng file gốc & thumbnail trên Cloudflare R2.`
                    : `Xóa vĩnh viễn ${confirmDelete.ids.length} bình luận đã chọn khỏi hệ thống.`
                  : confirmDelete.kind === "photos"
                    ? `${confirmDelete.ids.length} ảnh sẽ ẩn khỏi toàn bộ người dùng và giữ nguyên trên R2 để có thể khôi phục.`
                    : `${confirmDelete.ids.length} bình luận sẽ ẩn khỏi toàn bộ người dùng và có thể khôi phục sau.`}
              </p>
            </div>
            {modalError && (
              <p role="alert" className="text-xs font-medium text-[var(--status-danger)]">
                {modalError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => {
                  setModalError(null);
                  setConfirmDelete(null);
                }}
                className="min-h-10 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-4 text-xs font-semibold"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => {
                  if (confirmDelete.kind === "photos") {
                    void handleDeletePhotos(confirmDelete.ids, confirmDelete.permanent);
                  } else {
                    void handleDeleteComments(confirmDelete.ids, confirmDelete.permanent);
                  }
                }}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--status-danger-solid)] px-4 text-xs font-semibold text-white"
              >
                {deleting && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                <span>
                  {deleting
                    ? "Đang xử lý…"
                    : confirmDelete.permanent
                      ? "Xóa vĩnh viễn"
                      : "Đưa vào thùng rác"}
                </span>
              </button>
            </div>
          </div>
        </ModalFrame>
      )}
    </div>
  );
}

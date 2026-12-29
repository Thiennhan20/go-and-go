"use client";

import {
  AlertTriangle,
  ArrowLeft,
  Clock,
  ExternalLink,
  ImageOff,
  KeyRound,
  Loader2,
  RotateCcw,
  Save,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ModalFrame } from "@/components/ui/ModalFrame";
import { RoomBadges } from "@/components/ui/RoomBadges";
import { SelectMenu, type SelectMenuOption } from "@/components/ui/SelectMenu";
import { useBodyScrollLock } from "@/lib/client/use-body-scroll-lock";
import type { AdminRoomDetailDto } from "@/lib/data/admin";
import type { RoomVisibility } from "@/lib/domain/types";
import type { AdminRole } from "@/lib/security/admin-auth";
import { AdminRoomContentSection } from "./room-detail/AdminRoomContentSection";
import {
  AdminRoomMembersSection,
  type PendingRoomConfirmAction,
} from "./room-detail/AdminRoomMembersSection";

const VISIBILITY_OPTIONS: SelectMenuOption[] = [
  { value: "public", label: "Công khai" },
  { value: "private", label: "Riêng tư" },
];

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

export function AdminRoomDetailClient({
  initialDetail,
  adminRole,
}: {
  initialDetail: AdminRoomDetailDto;
  adminRole: AdminRole;
}) {
  const isSuperAdmin = adminRole === "super_admin";
  const router = useRouter();
  const [detail, setDetail] = useState<AdminRoomDetailDto>(initialDetail);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [name, setName] = useState(initialDetail.room.name);
  const [visibility, setVisibility] = useState<RoomVisibility>(initialDetail.room.visibility);
  const [meetingLabel, setMeetingLabel] = useState(initialDetail.room.meetingLabel ?? "");
  const [newPassword, setNewPassword] = useState("");
  const [deleteModalMode, setDeleteModalMode] = useState<"soft" | "hard" | null>(null);
  const [confirmAction, setConfirmAction] = useState<PendingRoomConfirmAction | null>(null);

  useBodyScrollLock(Boolean(deleteModalMode) || Boolean(confirmAction));

  function syncForm(next: AdminRoomDetailDto) {
    setDetail(next);
    setName(next.room.name);
    setVisibility(next.room.visibility);
    setMeetingLabel(next.room.meetingLabel ?? "");
  }

  async function patchRoom(
    actionKey: string,
    payload: Record<string, unknown>,
    successMsg: string,
  ) {
    setBusy(actionKey);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/rooms/${encodeURIComponent(detail.room.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as AdminRoomDetailDto & {
        error?: { message?: string };
      };
      if (!res.ok || !data.room) {
        setError(data.error?.message || "Không thể cập nhật phòng.");
        return;
      }
      syncForm(data);
      setNotice(successMsg);
    } catch {
      setError("Mất kết nối khi cập nhật phòng.");
    } finally {
      setBusy(null);
    }
  }

  async function runAction(
    actionKey: string,
    payload: Record<string, unknown>,
    successMsg: string,
  ) {
    setBusy(actionKey);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/rooms/${encodeURIComponent(detail.room.id)}/actions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as AdminRoomDetailDto & {
        error?: { message?: string };
      };
      if (!res.ok || !data.room) {
        setError(data.error?.message || "Không thể thực hiện thao tác.");
        return;
      }
      syncForm(data);
      setNotice(successMsg);
    } catch {
      setError("Mất kết nối khi thực hiện thao tác.");
    } finally {
      setBusy(null);
    }
  }

  async function handleSoftDeletePhoto(photoId: string) {
    setBusy(`photo-${photoId}`);
    setError(null);
    try {
      const res = await fetch("/api/admin/moderation/photos", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ photoIds: [photoId], permanent: false }),
      });
      if (!res.ok) {
        setError("Không thể đưa ảnh vào thùng rác.");
        return;
      }
      const nowIso = new Date().toISOString();
      setDetail((prev) => ({
        ...prev,
        photos: prev.photos.map((p) =>
          p.id === photoId ? { ...p, isDeleted: true, deletedAt: nowIso } : p,
        ),
        stats: { ...prev.stats, photoCount: Math.max(0, prev.stats.photoCount - 1) },
      }));
      setNotice("Đã đưa ảnh vào thùng rác.");
    } finally {
      setBusy(null);
    }
  }

  async function handleRestorePhoto(photoId: string) {
    setBusy(`photo-${photoId}`);
    setError(null);
    try {
      const res = await fetch("/api/admin/moderation/photos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "restore", photoIds: [photoId] }),
      });
      if (!res.ok) {
        setError("Không thể khôi phục ảnh này.");
        return;
      }
      setDetail((prev) => ({
        ...prev,
        photos: prev.photos.map((p) =>
          p.id === photoId ? { ...p, isDeleted: false, deletedAt: null, deletedBy: null } : p,
        ),
        stats: { ...prev.stats, photoCount: prev.stats.photoCount + 1 },
      }));
      setNotice("Đã khôi phục ảnh.");
    } finally {
      setBusy(null);
    }
  }

  async function handleHardDeletePhoto(photoId: string) {
    setBusy(`photo-${photoId}`);
    setError(null);
    try {
      const res = await fetch("/api/admin/moderation/photos", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ photoIds: [photoId], permanent: true }),
      });
      if (!res.ok) {
        setError("Không thể xóa vĩnh viễn ảnh này.");
        return;
      }
      setDetail((prev) => ({
        ...prev,
        photos: prev.photos.filter((p) => p.id !== photoId),
      }));
      setNotice("Đã xóa vĩnh viễn ảnh và dọn file R2.");
    } finally {
      setBusy(null);
    }
  }

  async function handleSoftDeleteComment(commentId: string) {
    setBusy(`comment-${commentId}`);
    setError(null);
    try {
      const res = await fetch("/api/admin/moderation/comments", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ commentIds: [commentId], permanent: false }),
      });
      if (!res.ok) {
        setError("Không thể đưa bình luận vào thùng rác.");
        return;
      }
      const nowIso = new Date().toISOString();
      setDetail((prev) => ({
        ...prev,
        comments: prev.comments.map((c) =>
          c.id === commentId ? { ...c, isDeleted: true, deletedAt: nowIso } : c,
        ),
        stats: { ...prev.stats, commentCount: Math.max(0, prev.stats.commentCount - 1) },
      }));
      setNotice("Đã đưa bình luận vào thùng rác.");
    } finally {
      setBusy(null);
    }
  }

  async function handleRestoreComment(commentId: string) {
    setBusy(`comment-${commentId}`);
    setError(null);
    try {
      const res = await fetch("/api/admin/moderation/comments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "restore", commentIds: [commentId] }),
      });
      if (!res.ok) {
        setError("Không thể khôi phục bình luận.");
        return;
      }
      setDetail((prev) => ({
        ...prev,
        comments: prev.comments.map((c) =>
          c.id === commentId ? { ...c, isDeleted: false, deletedAt: null, deletedBy: null } : c,
        ),
        stats: { ...prev.stats, commentCount: prev.stats.commentCount + 1 },
      }));
      setNotice("Đã khôi phục bình luận.");
    } finally {
      setBusy(null);
    }
  }

  async function handleHardDeleteComment(commentId: string) {
    setBusy(`comment-${commentId}`);
    setError(null);
    try {
      const res = await fetch("/api/admin/moderation/comments", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ commentIds: [commentId], permanent: true }),
      });
      if (!res.ok) {
        setError("Không thể xóa vĩnh viễn bình luận.");
        return;
      }
      setDetail((prev) => ({
        ...prev,
        comments: prev.comments.filter((c) => c.id !== commentId),
      }));
      setNotice("Đã xóa vĩnh viễn bình luận.");
    } finally {
      setBusy(null);
    }
  }

  async function handleDeleteRoom(permanent: boolean) {
    setBusy("delete_room");
    setError(null);
    try {
      const res = await fetch(
        `/api/admin/rooms/${encodeURIComponent(detail.room.id)}${permanent ? "?permanent=true" : ""}`,
        {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ permanent }),
        },
      );
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
        setError(data.error?.message || "Không thể xóa phòng.");
        return;
      }
      setDeleteModalMode(null);
      if (permanent) {
        router.push("/admin/rooms?status=deleted");
        router.refresh();
      } else {
        setDetail((prev) => ({
          ...prev,
          room: {
            ...prev.room,
            isDeleted: true,
            deletedAt: new Date().toISOString(),
          },
        }));
        setNotice("Đã đưa phòng vào thùng rác.");
      }
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
        <div className="min-w-0 space-y-1.5">
          <Link
            href="/admin/rooms"
            className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Quay lại danh sách phòng</span>
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="break-words text-xl font-bold tracking-[-0.02em]">
              {detail.room.name}
            </h1>
            <RoomBadges visibility={detail.room.visibility} />
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                detail.room.isDeleted
                  ? "bg-[var(--status-danger-soft)] text-[var(--status-danger)]"
                  : detail.room.isExpired
                    ? "bg-[var(--bg-subtle)] text-[var(--ink-secondary)]"
                    : "bg-[var(--status-finalized-soft)] text-[var(--status-finalized)]"
              }`}
            >
              {detail.room.isDeleted
                ? "Trong thùng rác"
                : detail.room.isExpired
                  ? "Đã hết hạn"
                  : "Đang hoạt động"}
            </span>
          </div>
          <p className="text-xs tabular-nums text-[var(--ink-muted)]">
            ID: <code>{detail.room.id}</code> · Hết hạn: {formatVnDateTime(detail.room.expiresAt)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!detail.room.isDeleted && (
            <Link
              href={`/groups/${detail.room.id}/today`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3.5 text-xs font-semibold hover:bg-[var(--bg-subtle)]"
            >
              <span>Mở trên app</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          )}
          {detail.room.isDeleted ? (
            <>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() =>
                  void runAction("restore_room", { action: "restore_room" }, "Đã khôi phục phòng.")
                }
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--status-finalized-solid)] px-3.5 text-xs font-semibold text-white hover:bg-[var(--status-finalized-solid-hover)] disabled:opacity-60"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Khôi phục phòng</span>
              </button>
              {isSuperAdmin && (
                <button
                  type="button"
                  onClick={() => setDeleteModalMode("hard")}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--status-danger-solid)] px-3.5 text-xs font-semibold text-white hover:bg-[var(--status-danger-solid-hover)]"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Xóa vĩnh viễn</span>
                </button>
              )}
            </>
          ) : (
            <button
              type="button"
              onClick={() => setDeleteModalMode("soft")}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--status-danger-solid)] px-3.5 text-xs font-semibold text-white hover:bg-[var(--status-danger-solid-hover)]"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Đưa vào thùng rác</span>
            </button>
          )}
        </div>
      </div>

      {detail.room.isDeleted && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--status-danger)]/35 bg-[var(--status-danger-soft)] px-4 py-3 text-sm text-[var(--status-danger)]">
          <div className="space-y-0.5">
            <p className="font-bold">Phòng này đang nằm trong thùng rác (đã xóa mềm)</p>
            <p className="text-xs opacity-90">
              Toàn bộ người dùng không nhìn thấy phòng này. Ảnh bìa và ảnh bài đăng vẫn được giữ nguyên trên R2
              {detail.room.deletedAt ? ` · Xóa lúc ${formatVnDateTime(detail.room.deletedAt)}` : ""}
              {detail.room.deletedByName ? ` bởi ${detail.room.deletedByName}` : ""}.
            </p>
          </div>
        </div>
      )}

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

      {/* Stats */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-4">
          <p className="text-xs font-semibold text-[var(--ink-muted)]">Thành viên</p>
          <p className="mt-1 text-2xl font-bold tabular-nums">{detail.stats.memberCount}</p>
        </div>
        <div className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-4">
          <p className="text-xs font-semibold text-[var(--ink-muted)]">Ảnh</p>
          <p className="mt-1 text-2xl font-bold tabular-nums">{detail.stats.photoCount}</p>
        </div>
        <div className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-4">
          <p className="text-xs font-semibold text-[var(--ink-muted)]">Lượt thích</p>
          <p className="mt-1 text-2xl font-bold tabular-nums">{detail.stats.likeCount}</p>
        </div>
        <div className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-4">
          <p className="text-xs font-semibold text-[var(--ink-muted)]">Bình luận</p>
          <p className="mt-1 text-2xl font-bold tabular-nums">{detail.stats.commentCount}</p>
        </div>
      </div>

      {/* Settings + Lifecycle */}
      <div className="grid gap-5 lg:grid-cols-[1.3fr_1fr]">
        <section className="space-y-4 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
          <h2 className="text-base font-bold">Chỉnh sửa thông tin phòng</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void patchRoom(
                "save_info",
                {
                  name: name.trim(),
                  visibility,
                  meetingLabel: meetingLabel.trim() || null,
                },
                "Đã lưu thay đổi phòng.",
              );
            }}
            className="space-y-3 text-sm"
          >
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-[var(--ink-secondary)]">Tên phòng</span>
              <input
                type="text"
                required
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="min-h-10 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3"
              />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="block space-y-1">
                <label
                  htmlFor="admin-room-visibility"
                  className="text-xs font-semibold text-[var(--ink-secondary)]"
                >
                  Chế độ
                </label>
                <SelectMenu
                  id="admin-room-visibility"
                  ariaLabel="Chế độ phòng"
                  value={visibility}
                  options={VISIBILITY_OPTIONS}
                  onChange={(val) => setVisibility(val as RoomVisibility)}
                />
              </div>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[var(--ink-secondary)]">
                  Vị trí phòng
                </span>
                <input
                  type="text"
                  maxLength={160}
                  value={meetingLabel}
                  onChange={(e) => setMeetingLabel(e.target.value)}
                  className="min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3"
                />
              </label>
            </div>
            <button
              type="submit"
              disabled={busy === "save_info"}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--accent-brick-solid)] px-4 text-xs font-semibold text-white hover:bg-[var(--accent-brick-solid-hover)] disabled:opacity-60"
            >
              {busy === "save_info" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>Lưu thay đổi</span>
            </button>
          </form>
        </section>

        <div className="space-y-5">
          {/* Lifecycle */}
          <section className="space-y-3 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
            <h2 className="flex items-center gap-2 text-base font-bold">
              <Clock className="h-4 w-4 text-[var(--accent-brick)]" aria-hidden="true" />
              <span>Hiển thị trên sảnh</span>
            </h2>
            <p className="text-xs tabular-nums text-[var(--ink-secondary)]">
              Đóng sảnh lúc: <strong>{formatVnDateTime(detail.room.expiresAt)}</strong>
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy !== null}
                onClick={() =>
                  void patchRoom("extend", { extendHours: 24 }, "Đã gia hạn hiển thị trên sảnh thêm 24 giờ.")
                }
                className="min-h-9 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3 text-xs font-semibold hover:bg-[var(--bg-subtle)] disabled:opacity-50"
              >
                +24 giờ
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() =>
                  void patchRoom("reopen", { reopenHours: 24 }, "Đã mở lại phòng lên sảnh công khai 24 giờ.")
                }
                className="min-h-9 rounded-xl bg-[var(--status-finalized-solid)] px-3 text-xs font-semibold text-white hover:bg-[var(--status-finalized-solid-hover)] disabled:opacity-50"
              >
                Mở lại lên sảnh 24h
              </button>
              <button
                type="button"
                disabled={busy !== null || detail.room.isExpired}
                onClick={() =>
                  setConfirmAction({
                    title: "Đóng phòng khỏi sảnh công khai?",
                    description:
                      "Phòng sẽ ẩn ngay khỏi sảnh công khai. Thành viên đã vào vẫn có thể đăng ảnh và bình luận bình thường.",
                    confirmLabel: "Đóng khỏi sảnh",
                    run: () =>
                      patchRoom("close", { closeNow: true }, "Đã đóng phòng khỏi sảnh công khai."),
                  })
                }
                className="min-h-9 rounded-xl border border-[var(--status-danger)]/35 bg-[var(--status-danger-soft)] px-3 text-xs font-semibold text-[var(--status-danger)] disabled:opacity-50"
              >
                Đóng khỏi sảnh ngay
              </button>
            </div>
          </section>

          {/* Password & Cover */}
          <section className="space-y-3 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
            <h2 className="flex items-center gap-2 text-base font-bold">
              <KeyRound className="h-4 w-4 text-[var(--accent-brick)]" aria-hidden="true" />
              <span>Mật khẩu &amp; Ảnh bìa</span>
            </h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newPassword.trim()) return;
                void patchRoom(
                  "set_pw",
                  { roomPassword: newPassword.trim() },
                  "Đã đặt lại mật khẩu phòng.",
                ).then(() => setNewPassword(""));
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                minLength={4}
                maxLength={64}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Mật khẩu mới (4–64 ký tự)"
                className="min-h-10 min-w-0 flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3 text-xs"
              />
              <button
                type="submit"
                disabled={busy !== null || newPassword.trim().length < 4}
                className="min-h-10 shrink-0 rounded-xl bg-[var(--ink-primary)] px-3 text-xs font-semibold text-[var(--bg-paper)] disabled:opacity-50"
              >
                Đặt
              </button>
            </form>
            <div className="flex flex-wrap gap-2">
              {detail.room.hasPassword && (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() =>
                    setConfirmAction({
                      title: "Gỡ mật khẩu phòng riêng tư?",
                      description:
                        "Sau khi gỡ, người ngoài sẽ chỉ vào được phòng bằng link mời từ chủ phòng hoặc Admin.",
                      confirmLabel: "Gỡ mật khẩu",
                      run: () =>
                        patchRoom("rm_pw", { removePassword: true }, "Đã gỡ mật khẩu phòng."),
                    })
                  }
                  className="min-h-9 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3 text-xs font-semibold hover:bg-[var(--bg-subtle)]"
                >
                  Gỡ mật khẩu
                </button>
              )}
              {detail.room.coverImageUrl && (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() =>
                    setConfirmAction({
                      title: "Gỡ ảnh bìa phòng?",
                      description:
                        "Ảnh bìa hiện tại sẽ bị xóa vĩnh viễn khỏi Cloudflare R2.",
                      confirmLabel: "Gỡ ảnh bìa",
                      run: () =>
                        patchRoom(
                          "rm_cover",
                          { removeCover: true },
                          "Đã gỡ ảnh bìa phòng khỏi R2.",
                        ),
                    })
                  }
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] px-3 text-xs font-semibold text-[var(--status-danger)]"
                >
                  <ImageOff className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Gỡ ảnh bìa</span>
                </button>
              )}
            </div>
          </section>
        </div>
      </div>

      <AdminRoomMembersSection
        detail={detail}
        busy={busy}
        formatVnDateTime={formatVnDateTime}
        onConfirmAction={setConfirmAction}
        onRunAction={runAction}
      />

      <AdminRoomContentSection
        detail={detail}
        busy={busy}
        isSuperAdmin={isSuperAdmin}
        formatVnDateTime={formatVnDateTime}
        onConfirmAction={setConfirmAction}
        onSoftDeletePhoto={handleSoftDeletePhoto}
        onRestorePhoto={handleRestorePhoto}
        onHardDeletePhoto={handleHardDeletePhoto}
        onSoftDeleteComment={handleSoftDeleteComment}
        onRestoreComment={handleRestoreComment}
        onHardDeleteComment={handleHardDeleteComment}
      />

      {confirmAction && (
        <ModalFrame
          titleId="admin-room-action-confirm-title"
          size="md"
          onClose={() => setConfirmAction(null)}
          disableDismiss={busy !== null}
        >
          <div className="flex shrink-0 items-center justify-between border-b border-[var(--border-paper)] px-5 py-4">
            <h2 id="admin-room-action-confirm-title" className="text-base font-bold">
              {confirmAction.title}
            </h2>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => setConfirmAction(null)}
              aria-label="Đóng"
              className="flex h-10 w-10 items-center justify-center rounded-xl text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          <div className="space-y-4 p-5 text-sm">
            <div className="flex items-start gap-2.5 rounded-xl border border-[var(--status-warning)]/25 bg-[var(--status-warning-soft)] p-3 text-xs text-[var(--status-warning)]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p className="leading-relaxed">{confirmAction.description}</p>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => setConfirmAction(null)}
                className="min-h-10 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-4 text-xs font-semibold"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => {
                  const target = confirmAction;
                  setConfirmAction(null);
                  void target.run();
                }}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--status-danger-solid)] px-4 text-xs font-semibold text-white hover:bg-[var(--status-danger-solid-hover)]"
              >
                <span>{confirmAction.confirmLabel}</span>
              </button>
            </div>
          </div>
        </ModalFrame>
      )}

      {deleteModalMode && (
        <ModalFrame
          titleId="admin-room-detail-del-title"
          size="md"
          onClose={() => setDeleteModalMode(null)}
          disableDismiss={busy === "delete_room"}
        >
          <div className="flex shrink-0 items-center justify-between border-b border-[var(--border-paper)] px-5 py-4">
            <h2 id="admin-room-detail-del-title" className="text-lg font-bold">
              {deleteModalMode === "hard"
                ? "Xóa vĩnh viễn phòng này?"
                : "Đưa phòng vào thùng rác?"}
            </h2>
            <button
              type="button"
              disabled={busy === "delete_room"}
              onClick={() => setDeleteModalMode(null)}
              aria-label="Đóng"
              className="flex h-10 w-10 items-center justify-center rounded-xl text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          <div className="space-y-4 p-5 text-sm">
            {deleteModalMode === "hard" ? (
              <p className="text-[var(--ink-secondary)]">
                Thao tác này sẽ xóa sạch DB, {detail.stats.photoCount} ảnh,{" "}
                {detail.stats.commentCount} bình luận và ảnh bìa trên R2 của phòng{" "}
                <strong>&ldquo;{detail.room.name}&rdquo;</strong>. Không thể hoàn tác.
              </p>
            ) : (
              <p className="text-[var(--ink-secondary)]">
                Phòng <strong>&ldquo;{detail.room.name}&rdquo;</strong> sẽ ẩn khỏi toàn bộ người dùng.
                Ảnh bìa, ảnh bài đăng và bình luận được giữ nguyên trạng để có thể khôi phục sau.
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={busy === "delete_room"}
                onClick={() => setDeleteModalMode(null)}
                className="min-h-11 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-4 text-sm font-semibold"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={busy === "delete_room"}
                onClick={() => void handleDeleteRoom(deleteModalMode === "hard")}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[var(--status-danger-solid)] px-4 text-sm font-semibold text-white hover:bg-[var(--status-danger-solid-hover)]"
              >
                {busy === "delete_room" && (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                )}
                <span>
                  {deleteModalMode === "hard" ? "Xóa vĩnh viễn" : "Đưa vào thùng rác"}
                </span>
              </button>
            </div>
          </div>
        </ModalFrame>
      )}
    </div>
  );
}

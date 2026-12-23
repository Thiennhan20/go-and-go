"use client";

import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  Check,
  Clock,
  Copy,
  Crown,
  ExternalLink,
  ImageOff,
  KeyRound,
  Link2,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  UserMinus,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ModalFrame } from "@/components/ui/ModalFrame";
import { RoomBadges } from "@/components/ui/RoomBadges";
import { SelectMenu, type SelectMenuOption } from "@/components/ui/SelectMenu";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { useBodyScrollLock } from "@/lib/client/use-body-scroll-lock";
import type { AdminRoomDetailDto } from "@/lib/data/admin";
import type { PollStatus, RoomVisibility } from "@/lib/domain/types";

const VISIBILITY_OPTIONS: SelectMenuOption[] = [
  { value: "public", label: "Công khai" },
  { value: "private", label: "Riêng tư" },
];

const POLL_STATUS_LABELS: Record<PollStatus, string> = {
  open: "Đang mở",
  finalized: "Đã chốt",
  expired: "Hết hạn",
};

type PendingConfirmAction = {
  title: string;
  description: string;
  confirmLabel: string;
  run: () => Promise<void>;
};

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
}: {
  initialDetail: AdminRoomDetailDto;
}) {
  const router = useRouter();
  const [detail, setDetail] = useState<AdminRoomDetailDto>(initialDetail);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [name, setName] = useState(initialDetail.room.name);
  const [description, setDescription] = useState(initialDetail.room.description ?? "");
  const [visibility, setVisibility] = useState<RoomVisibility>(initialDetail.room.visibility);
  const [meetingLabel, setMeetingLabel] = useState(initialDetail.room.meetingLabel ?? "");
  const [newPassword, setNewPassword] = useState("");
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState<PendingConfirmAction | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);

  useBodyScrollLock(deleteModalOpen || Boolean(confirmAction));

  function syncForm(next: AdminRoomDetailDto) {
    setDetail(next);
    setName(next.room.name);
    setDescription(next.room.description ?? "");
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

  async function handleDeletePhoto(photoId: string) {
    setBusy(`photo-${photoId}`);
    setError(null);
    try {
      const res = await fetch("/api/admin/moderation/photos", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ photoIds: [photoId] }),
      });
      if (!res.ok) {
        setError("Không thể xóa ảnh này.");
        return;
      }
      setDetail((prev) => ({
        ...prev,
        photos: prev.photos.filter((p) => p.id !== photoId),
        stats: { ...prev.stats, photoCount: Math.max(0, prev.stats.photoCount - 1) },
      }));
      setNotice("Đã xóa ảnh và dọn file R2.");
    } finally {
      setBusy(null);
    }
  }

  async function handleDeleteComment(commentId: string) {
    setBusy(`comment-${commentId}`);
    setError(null);
    try {
      const res = await fetch("/api/admin/moderation/comments", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ commentIds: [commentId] }),
      });
      if (!res.ok) {
        setError("Không thể xóa bình luận.");
        return;
      }
      setDetail((prev) => ({
        ...prev,
        comments: prev.comments.filter((c) => c.id !== commentId),
        stats: { ...prev.stats, commentCount: Math.max(0, prev.stats.commentCount - 1) },
      }));
      setNotice("Đã xóa bình luận.");
    } finally {
      setBusy(null);
    }
  }

  async function handleDeleteRoom() {
    setBusy("delete_room");
    setError(null);
    try {
      const res = await fetch(`/api/admin/rooms/${encodeURIComponent(detail.room.id)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
        setError(data.error?.message || "Không thể xóa phòng.");
        return;
      }
      router.push("/admin/rooms");
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  const activeInvite = detail.invites.find((i) => i.isActive) ?? null;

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
                detail.room.isExpired
                  ? "bg-[var(--bg-subtle)] text-[var(--ink-secondary)]"
                  : "bg-[var(--status-finalized-soft)] text-[var(--status-finalized)]"
              }`}
            >
              {detail.room.isExpired ? "Đã hết hạn" : "Đang hoạt động"}
            </span>
          </div>
          <p className="text-xs tabular-nums text-[var(--ink-muted)]">
            ID: <code>{detail.room.id}</code> · Hết hạn: {formatVnDateTime(detail.room.expiresAt)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/groups/${detail.room.id}/today`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3.5 text-xs font-semibold hover:bg-[var(--bg-subtle)]"
          >
            <span>Mở trên app</span>
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
          <button
            type="button"
            onClick={() => setDeleteModalOpen(true)}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--status-danger-solid)] px-3.5 text-xs font-semibold text-white hover:bg-[var(--status-danger-solid-hover)]"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Xóa phòng</span>
          </button>
        </div>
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
                  description: description.trim() || null,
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
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-[var(--ink-secondary)]">Mô tả</span>
              <textarea
                rows={2}
                maxLength={240}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3 py-2"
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
                  Điểm hẹn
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
              <span>Vòng đời phòng</span>
            </h2>
            <p className="text-xs tabular-nums text-[var(--ink-secondary)]">
              Hết hạn hiện tại: <strong>{formatVnDateTime(detail.room.expiresAt)}</strong>
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy !== null}
                onClick={() =>
                  void patchRoom("extend", { extendHours: 24 }, "Đã gia hạn phòng thêm 24 giờ.")
                }
                className="min-h-9 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3 text-xs font-semibold hover:bg-[var(--bg-subtle)] disabled:opacity-50"
              >
                +24 giờ
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() =>
                  void patchRoom("reopen", { reopenHours: 24 }, "Đã mở lại phòng 24 giờ.")
                }
                className="min-h-9 rounded-xl bg-[var(--status-finalized-solid)] px-3 text-xs font-semibold text-white hover:bg-[var(--status-finalized-solid-hover)] disabled:opacity-50"
              >
                Mở lại 24h
              </button>
              <button
                type="button"
                disabled={busy !== null || detail.room.isExpired}
                onClick={() =>
                  setConfirmAction({
                    title: "Đóng phòng ngay lập tức?",
                    description:
                      "Phòng sẽ chuyển sang trạng thái hết hạn ngay. Thành viên chỉ còn xem được nội dung cũ.",
                    confirmLabel: "Đóng ngay",
                    run: () =>
                      patchRoom("close", { closeNow: true }, "Đã đóng / cho phòng hết hạn ngay."),
                  })
                }
                className="min-h-9 rounded-xl border border-[var(--status-danger)]/35 bg-[var(--status-danger-soft)] px-3 text-xs font-semibold text-[var(--status-danger)] disabled:opacity-50"
              >
                Đóng ngay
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

      {/* Members & Invites */}
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="space-y-3 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
          <h2 className="flex items-center gap-2 text-base font-bold">
            <Users className="h-4 w-4 text-[var(--accent-brick)]" aria-hidden="true" />
            <span>Thành viên ({detail.members.length})</span>
          </h2>
          <ul className="max-h-72 space-y-2 overflow-y-auto">
            {detail.members.map((m) => (
              <li
                key={m.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] px-3 py-2.5"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <UserAvatar name={m.displayName} avatarUrl={m.avatarUrl} size="sm" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <Link
                        href={`/admin/users?q=${encodeURIComponent(m.userId)}`}
                        className="truncate text-sm font-semibold hover:text-[var(--accent-brick)] hover:underline"
                      >
                        {m.displayName}
                      </Link>
                      {m.role === "owner" && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--status-warning-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--status-warning)]">
                          <Crown className="h-3 w-3" aria-hidden="true" />
                          Chủ
                        </span>
                      )}
                    </div>
                    <p className="truncate text-xs text-[var(--ink-muted)]">{m.email}</p>
                  </div>
                </div>
                {m.role !== "owner" && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() =>
                        setConfirmAction({
                          title: "Chuyển quyền chủ phòng?",
                          description: `Quyền chủ phòng sẽ chuyển cho "${m.displayName}". Chủ phòng cũ sẽ trở thành thành viên thường.`,
                          confirmLabel: "Chuyển chủ",
                          run: () =>
                            runAction(
                              `owner-${m.userId}`,
                              { action: "transfer_owner", userId: m.userId },
                              `Đã chuyển chủ phòng cho ${m.displayName}.`,
                            ),
                        })
                      }
                      className="min-h-8 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-[11px] font-semibold hover:bg-[var(--bg-subtle)]"
                    >
                      Chuyển chủ
                    </button>
                    <button
                      type="button"
                      disabled={busy !== null}
                      aria-label={`Đuổi ${m.displayName}`}
                      onClick={() =>
                        setConfirmAction({
                          title: "Đuổi thành viên khỏi phòng?",
                          description: `"${m.displayName}" sẽ bị gỡ khỏi phòng này ngay lập tức.`,
                          confirmLabel: "Đuổi thành viên",
                          run: () =>
                            runAction(
                              `kick-${m.userId}`,
                              { action: "remove_member", userId: m.userId },
                              `Đã đuổi ${m.displayName} khỏi phòng.`,
                            ),
                        })
                      }
                      className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-[var(--status-danger-soft)] px-2.5 text-[11px] font-semibold text-[var(--status-danger)]"
                    >
                      <UserMinus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Đuổi</span>
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>

        <section className="space-y-3 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-base font-bold">
              <Link2 className="h-4 w-4 text-[var(--accent-brick)]" aria-hidden="true" />
              <span>Link mời</span>
            </h2>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy !== null}
                onClick={() =>
                  void runAction("new_inv", { action: "create_invite" }, "Đã tạo link mời mới.")
                }
                className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-[var(--ink-primary)] px-2.5 text-[11px] font-semibold text-[var(--bg-paper)]"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Tạo mới</span>
              </button>
              <button
                type="button"
                disabled={busy !== null || !activeInvite}
                onClick={() =>
                  void runAction("rev_inv", { action: "revoke_invites" }, "Đã thu hồi mọi link mời.")
                }
                className="min-h-8 rounded-lg bg-[var(--status-danger-soft)] px-2.5 text-[11px] font-semibold text-[var(--status-danger)] disabled:opacity-50"
              >
                Thu hồi hết
              </button>
            </div>
          </div>

          {activeInvite ? (
            <div className="space-y-2 rounded-xl border border-[var(--status-finalized)]/30 bg-[var(--status-finalized-soft)] p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-[var(--status-finalized)]">Link đang hoạt động</p>
                <button
                  type="button"
                  onClick={() => {
                    const url = `${window.location.origin}/invite/${activeInvite.token}`;
                    void navigator.clipboard?.writeText(url);
                    setCopiedInvite(true);
                    setTimeout(() => setCopiedInvite(false), 2000);
                  }}
                  className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-[var(--status-finalized-solid)] px-2.5 font-semibold text-white hover:bg-[var(--status-finalized-solid-hover)]"
                >
                  {copiedInvite ? (
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{copiedInvite ? "Đã chép" : "Sao chép"}</span>
                </button>
              </div>
              <code className="block break-all text-[var(--ink-primary)]">
                /invite/{activeInvite.token}
              </code>
              <p className="text-[var(--ink-secondary)]">
                Hết hạn: {formatVnDateTime(activeInvite.expiresAt)}
              </p>
            </div>
          ) : (
            <p className="text-xs text-[var(--ink-muted)]">Hiện không có link mời nào đang mở.</p>
          )}
        </section>
      </div>

      {/* Poll & Nominations */}
      {detail.latestPoll && (
        <section className="space-y-3 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold">
              Bình chọn hiện tại ({detail.latestPoll.pollDate}) ·{" "}
              <span className="text-[var(--accent-brick)]">
                {POLL_STATUS_LABELS[detail.latestPoll.status]}
              </span>
            </h2>
            <div className="flex flex-wrap gap-1.5">
              {(["open", "finalized", "expired"] as PollStatus[]).map((st) => (
                <button
                  key={st}
                  type="button"
                  disabled={busy !== null || detail.latestPoll!.status === st}
                  onClick={() =>
                    void runAction(
                      `poll-${st}`,
                      { action: "update_poll_status", pollId: detail.latestPoll!.id, status: st },
                      `Đã đổi trạng thái bình chọn sang "${POLL_STATUS_LABELS[st]}".`,
                    )
                  }
                  className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-paper)] px-2.5 text-[11px] font-semibold disabled:opacity-45"
                >
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                  <span>{st === "open" ? "Mở lại" : st === "finalized" ? "Chốt" : "Hết hạn"}</span>
                </button>
              ))}
            </div>
          </div>

          {detail.latestPoll.nominations.length === 0 ? (
            <p className="text-xs text-[var(--ink-muted)]">Chưa có địa điểm đề xuất nào.</p>
          ) : (
            <ul className="space-y-2">
              {detail.latestPoll.nominations.map((n) => (
                <li
                  key={n.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] px-3.5 py-2.5 text-sm"
                >
                  <div className="min-w-0">
                    <p className="font-semibold">{n.placeName}</p>
                    <p className="text-xs text-[var(--ink-muted)]">
                      {n.voteCount} phiếu · bởi {n.nominatedByName}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() =>
                      setConfirmAction({
                        title: "Xóa đề xuất địa điểm?",
                        description: `Đề xuất "${n.placeName}" cùng toàn bộ ${n.voteCount} phiếu bình chọn sẽ bị xóa.`,
                        confirmLabel: "Xóa đề xuất",
                        run: () =>
                          runAction(
                            `nom-${n.id}`,
                            { action: "delete_nomination", nominationId: n.id },
                            `Đã xóa đề xuất "${n.placeName}".`,
                          ),
                      })
                    }
                    className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-[var(--status-danger-soft)] px-2.5 text-xs font-semibold text-[var(--status-danger)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Xóa</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* Room Photos & Comments */}
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="space-y-3 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-base font-bold">
              <Camera className="h-4 w-4 text-[var(--accent-brick)]" aria-hidden="true" />
              <span>Ảnh trong phòng ({detail.photos.length})</span>
            </h2>
            <Link
              href={`/admin/moderation?tab=photos&groupId=${encodeURIComponent(detail.room.id)}`}
              className="text-xs font-semibold text-[var(--accent-brick)] hover:underline"
            >
              Xem trong Kiểm duyệt →
            </Link>
          </div>
          {detail.photos.length === 0 ? (
            <p className="text-xs text-[var(--ink-muted)]">Chưa có ảnh nào.</p>
          ) : (
            <div className="grid max-h-80 grid-cols-2 gap-2.5 overflow-y-auto sm:grid-cols-3">
              {detail.photos.map((p) => (
                <div
                  key={p.id}
                  className="overflow-hidden rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)]"
                >
                  <img
                    src={p.thumbnailUrl || p.signedUrl}
                    alt={p.caption || "Ảnh trong phòng"}
                    className="aspect-square w-full object-cover"
                  />
                  <div className="flex items-center justify-between gap-1 p-2">
                    <span className="truncate text-[11px] font-medium">{p.uploadedByName}</span>
                    <button
                      type="button"
                      disabled={busy === `photo-${p.id}`}
                      aria-label="Xóa ảnh"
                      onClick={() =>
                        setConfirmAction({
                          title: "Xóa ảnh này?",
                          description: `Ảnh của "${p.uploadedByName}" sẽ bị xóa vĩnh viễn khỏi DB và Cloudflare R2.`,
                          confirmLabel: "Xóa ảnh",
                          run: () => handleDeletePhoto(p.id),
                        })
                      }
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--status-danger-soft)] text-[var(--status-danger)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="space-y-3 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-base font-bold">
              <MessageSquare className="h-4 w-4 text-[var(--accent-brick)]" aria-hidden="true" />
              <span>Bình luận ({detail.comments.length})</span>
            </h2>
            <Link
              href={`/admin/moderation?tab=comments&groupId=${encodeURIComponent(detail.room.id)}`}
              className="text-xs font-semibold text-[var(--accent-brick)] hover:underline"
            >
              Xem trong Kiểm duyệt →
            </Link>
          </div>
          {detail.comments.length === 0 ? (
            <p className="text-xs text-[var(--ink-muted)]">Chưa có bình luận nào.</p>
          ) : (
            <ul className="max-h-80 space-y-2 overflow-y-auto">
              {detail.comments.map((c) => (
                <li
                  key={c.id}
                  className="flex items-start justify-between gap-2 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] p-3 text-xs"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="font-semibold text-[var(--ink-primary)]">{c.authorName}</p>
                    <p className="break-words text-[var(--ink-secondary)]">{c.content}</p>
                    <p className="text-[11px] tabular-nums text-[var(--ink-muted)]">
                      {formatVnDateTime(c.createdAt)}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busy === `comment-${c.id}`}
                    aria-label="Xóa bình luận"
                    onClick={() =>
                      setConfirmAction({
                        title: "Xóa bình luận này?",
                        description: `Bình luận của "${c.authorName}" sẽ bị xóa vĩnh viễn.`,
                        confirmLabel: "Xóa bình luận",
                        run: () => handleDeleteComment(c.id),
                      })
                    }
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--status-danger-soft)] text-[var(--status-danger)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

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

      {deleteModalOpen && (
        <ModalFrame
          titleId="admin-room-detail-del-title"
          size="md"
          onClose={() => setDeleteModalOpen(false)}
          disableDismiss={busy === "delete_room"}
        >
          <div className="flex shrink-0 items-center justify-between border-b border-[var(--border-paper)] px-5 py-4">
            <h2 id="admin-room-detail-del-title" className="text-lg font-bold">
              Xóa vĩnh viễn phòng này?
            </h2>
            <button
              type="button"
              disabled={busy === "delete_room"}
              onClick={() => setDeleteModalOpen(false)}
              aria-label="Đóng"
              className="flex h-10 w-10 items-center justify-center rounded-xl text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          <div className="space-y-4 p-5 text-sm">
            <p className="text-[var(--ink-secondary)]">
              Thao tác này sẽ xóa sạch DB, {detail.stats.photoCount} ảnh, {detail.stats.commentCount}{" "}
              bình luận và ảnh bìa trên R2 của phòng <strong>&ldquo;{detail.room.name}&rdquo;</strong>.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={busy === "delete_room"}
                onClick={() => setDeleteModalOpen(false)}
                className="min-h-11 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-4 text-sm font-semibold"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={busy === "delete_room"}
                onClick={() => void handleDeleteRoom()}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[var(--status-danger-solid)] px-4 text-sm font-semibold text-white hover:bg-[var(--status-danger-solid-hover)]"
              >
                {busy === "delete_room" && (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                )}
                <span>Xóa vĩnh viễn</span>
              </button>
            </div>
          </div>
        </ModalFrame>
      )}
    </div>
  );
}


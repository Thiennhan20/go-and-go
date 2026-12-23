"use client";

import { Eye, EyeOff, KeyRound, Lock, Trash2, UserPlus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { AuthModal } from "@/components/auth/AuthModal";
import { LocationPickerField } from "@/components/location/LocationPickerField";
import { RoomBadges } from "@/components/ui/RoomBadges";
import {
  consumePendingAuthAction,
  type PendingAuthAction,
  savePendingAuthAction,
} from "@/lib/client/pending-auth-action";
import { formatRemaining24h } from "@/lib/domain/room-expiry";
import type { GroupOverviewPayload, Profile } from "@/lib/domain/types";
import {
  ROOM_PASSWORD_MAX_LENGTH,
  ROOM_PASSWORD_MIN_LENGTH,
} from "@/lib/security/room-password";
import { InviteLinkSection } from "./InviteLinkSection";
import { MemberListSection } from "./MemberListSection";

interface GroupClientProps {
  groupId: string;
  siteUrl: string;
  profile: Profile | null;
  initialOverview: GroupOverviewPayload;
}

export function GroupClient({
  groupId,
  siteUrl,
  profile: initialProfile,
  initialOverview,
}: GroupClientProps) {
  const router = useRouter();
  const [profile, setProfile] = useState<Profile | null>(initialProfile);
  const [overview, setOverview] = useState<GroupOverviewPayload>(initialOverview);
  const [groupName, setGroupName] = useState(initialOverview.group.name);
  const [groupDescription, setGroupDescription] = useState(initialOverview.group.description ?? "");
  const [meetingLocation, setMeetingLocation] = useState<{
    label: string;
    lat: number | null;
    lng: number | null;
  }>({
    label: initialOverview.group.meetingLabel ?? "",
    lat: initialOverview.group.meetingLat ?? null,
    lng: initialOverview.group.meetingLng ?? null,
  });
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [newRoomPassword, setNewRoomPassword] = useState("");
  const [showNewRoomPassword, setShowNewRoomPassword] = useState(false);
  const [copied, setCopied] = useState(false);
  const [canNativeShare, setCanNativeShare] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const resumedRef = useRef(false);

  const isOwner = overview.myRole === "owner";
  const isMember = overview.isMember;
  const remaining = formatRemaining24h(overview.group.expiresAt);
  const originBase = typeof window !== "undefined" ? window.location.origin : siteUrl;
  const inviteUrl = overview.activeInvite
    ? `${originBase}/invite/${overview.activeInvite.token}`
    : null;

  const refreshOverview = useCallback(async () => {
    const res = await fetch(`/api/groups/${groupId}`, { cache: "no-store" });
    if (res.ok) {
      const json = (await res.json()) as GroupOverviewPayload;
      setOverview(json);
      setGroupName(json.group.name);
      setGroupDescription(json.group.description ?? "");
      setMeetingLocation({
        label: json.group.meetingLabel ?? "",
        lat: json.group.meetingLat ?? null,
        lng: json.group.meetingLng ?? null,
      });
    }
  }, [groupId]);

  useEffect(() => {
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      setCanNativeShare(true);
    }
  }, []);

  useEffect(() => {
    if (!profile || isMember || remaining.expired || resumedRef.current) return;
    const pending = consumePendingAuthAction(
      (a): a is Extract<PendingAuthAction, { type: "join_room" }> =>
        a.type === "join_room" && a.source === "group" && a.groupId === groupId,
    );
    if (!pending) return;
    resumedRef.current = true;
    void (async () => {
      const res = await fetch(`/api/groups/${groupId}/join`, { method: "POST" });
      if (res.ok) {
        await refreshOverview();
        router.refresh();
      }
    })();
  }, [profile, isMember, remaining.expired, groupId, refreshOverview, router]);

  async function handleJoinPublic() {
    if (!profile) {
      setAuthOpen(true);
      return;
    }
    setBusy("join");
    setError(null);
    try {
      const res = await fetch(`/api/groups/${groupId}/join`, { method: "POST" });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setError(json.error?.message || "Không thể tham gia phòng.");
        return;
      }
      await refreshOverview();
      router.refresh();
    } catch {
      setError("Mất kết nối khi tham gia phòng. Vui lòng thử lại.");
    } finally {
      setBusy(null);
    }
  }

  async function handleCopyInvite() {
    if (!inviteUrl) return;
    const textToCopy = `Tham gia phòng "${overview.group.name}" trên Đi Đâu Đây để chọn chỗ và xem ảnh nhé:\n${inviteUrl}`;
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(textToCopy);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      try {
        const ta = document.createElement("textarea");
        ta.value = textToCopy;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        ta.style.left = "-9999px";
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        ok = document.execCommand("copy");
        document.body.removeChild(ta);
      } catch {
        ok = false;
      }
    }
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } else {
      setNotice(`Link mời của phòng: ${inviteUrl}`);
    }
  }

  async function handleNativeShare() {
    if (!inviteUrl || typeof navigator === "undefined" || typeof navigator.share !== "function") {
      return;
    }
    try {
      await navigator.share({
        title: `Mời tham gia phòng ${overview.group.name}`,
        text: `Tham gia phòng "${overview.group.name}" trên Đi Đâu Đây nhé:`,
        url: inviteUrl,
      });
    } catch {
      // Người dùng đóng bảng chia sẻ
    }
  }

  async function handleRotateInvite() {
    setBusy("rotate_invite");
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/groups/${groupId}/invites`, { method: "POST" });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setError(json.error?.message || "Không thể tạo link mời mới.");
        return;
      }
      await refreshOverview();
      setNotice("Đã tạo link mời mới (link cũ đã hết hiệu lực).");
    } catch {
      setError("Mất kết nối khi tạo link mời mới. Vui lòng thử lại.");
    } finally {
      setBusy(null);
    }
  }

  async function handleRevokeInvite() {
    setBusy("revoke_invite");
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/groups/${groupId}/invites`, { method: "DELETE" });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setError(json.error?.message || "Không thể thu hồi link mời.");
        return;
      }
      await refreshOverview();
      setNotice("Đã thu hồi link mời hiện tại.");
    } catch {
      setError("Mất kết nối khi thu hồi link mời. Vui lòng thử lại.");
    } finally {
      setBusy(null);
    }
  }

  async function handleSaveRoomSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!groupName.trim()) {
      setError("Vui lòng nhập tên phòng.");
      return;
    }
    setBusy("save_group");
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/groups/${groupId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: groupName.trim(),
          description: groupDescription.trim() || null,
          meetingLabel: meetingLocation.label.trim() || null,
          meetingLat: meetingLocation.lat,
          meetingLng: meetingLocation.lng,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error?.message || "Không thể cập nhật thông tin phòng.");
        return;
      }
      await refreshOverview();
      router.refresh();
      setNotice("Đã lưu thông tin phòng.");
    } catch {
      setError("Mất kết nối khi lưu thông tin phòng. Vui lòng thử lại.");
    } finally {
      setBusy(null);
    }
  }

  async function handleLeaveRoom() {
    if (!profile) return;
    setBusy("leave_room");
    setError(null);
    try {
      const res = await fetch(`/api/groups/${groupId}/members/${profile.id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setError(json.error?.message || "Không thể rời phòng.");
        return;
      }
      router.push("/");
      router.refresh();
    } catch {
      setError("Mất kết nối khi rời phòng. Vui lòng thử lại.");
    } finally {
      setBusy(null);
    }
  }

  async function handleDeleteRoom() {
    setBusy("delete_room");
    setError(null);
    try {
      const res = await fetch(`/api/groups/${groupId}`, { method: "DELETE" });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setError(json.error?.message || "Không thể xóa phòng.");
        return;
      }
      router.push("/");
      router.refresh();
    } catch {
      setError("Mất kết nối khi xóa phòng. Vui lòng thử lại.");
    } finally {
      setBusy(null);
    }
  }

  async function handleRemoveMember(targetUserId: string, name: string) {
    setBusy(`remove_${targetUserId}`);
    setError(null);
    try {
      const res = await fetch(`/api/groups/${groupId}/members/${targetUserId}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setError(json.error?.message || "Không thể xóa thành viên.");
        return;
      }
      await refreshOverview();
      setNotice(`Đã gỡ ${name} khỏi phòng.`);
    } catch {
      setError("Mất kết nối khi gỡ thành viên. Vui lòng thử lại.");
    } finally {
      setBusy(null);
    }
  }

  async function handleSaveRoomPassword(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newRoomPassword.trim();
    if (trimmed.length < ROOM_PASSWORD_MIN_LENGTH || trimmed.length > ROOM_PASSWORD_MAX_LENGTH) {
      setError(
        `Mật khẩu phòng cần từ ${ROOM_PASSWORD_MIN_LENGTH} đến ${ROOM_PASSWORD_MAX_LENGTH} ký tự.`,
      );
      return;
    }
    setBusy("save_password");
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/groups/${groupId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomPassword: trimmed }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error?.message || "Không thể cập nhật mật khẩu phòng.");
        return;
      }
      setNewRoomPassword("");
      setShowNewRoomPassword(false);
      await refreshOverview();
      setNotice("Đã cập nhật mật khẩu cho phòng riêng tư.");
    } catch {
      setError("Mất kết nối khi cập nhật mật khẩu phòng. Vui lòng thử lại.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <RoomBadges
              visibility={overview.group.visibility}
              expiresAt={overview.group.expiresAt}
              showRemaining
            />

            <h1 className="break-words text-2xl font-bold tracking-[-0.02em]">
              {overview.group.name}
            </h1>
            <p className="text-sm text-[var(--ink-secondary)]">
              {overview.memberCount} thành viên
              {isMember
                ? ` · Vai trò của bạn: ${isOwner ? "Chủ phòng" : "Thành viên"}`
                : " · Bạn đang xem chế độ khách"}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isMember && !remaining.expired && overview.group.visibility === "public" && (
              <button
                type="button"
                disabled={busy === "join"}
                onClick={handleJoinPublic}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--accent-brick-solid)] px-4 text-xs font-semibold text-white hover:bg-[var(--accent-brick-solid-hover)] disabled:opacity-60"
              >
                <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{busy === "join" ? "Đang tham gia..." : "Tham gia phòng"}</span>
              </button>
            )}
          </div>
        </div>

        {isOwner && (
          <form
            onSubmit={handleSaveRoomSettings}
            className="mt-3 space-y-3 border-t border-[var(--border-paper)] pt-4"
          >
            <h2 className="text-sm font-bold text-[var(--ink-primary)]">Cài đặt phòng</h2>
            <div>
              <label
                htmlFor="edit-group-name"
                className="block text-xs font-semibold text-[var(--ink-secondary)]"
              >
                Tên phòng
              </label>
              <input
                id="edit-group-name"
                type="text"
                maxLength={80}
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                className="mt-1 min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3.5 text-base sm:text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="edit-group-description"
                className="block text-xs font-semibold text-[var(--ink-secondary)]"
              >
                Mô tả ngắn (không bắt buộc)
              </label>
              <textarea
                id="edit-group-description"
                rows={2}
                maxLength={240}
                value={groupDescription}
                onChange={(e) => setGroupDescription(e.target.value)}
                placeholder="Ví dụ: Ai rảnh ghé qua uống trà sữa nói chuyện cho vui..."
                className="mt-1 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3.5 py-2.5 text-base sm:text-sm"
              />
            </div>

            <LocationPickerField
              title="Vị trí buổi hẹn"
              openSignal={true}
              autoLocateOnOpen={false}
              allowClear
              disabled={busy === "save_group"}
              value={meetingLocation}
              onChange={setMeetingLocation}
            />

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={busy === "save_group"}
                className="min-h-10 rounded-xl bg-[var(--ink-primary)] px-5 text-sm font-semibold text-[var(--bg-paper)] hover:opacity-90 disabled:opacity-60"
              >
                {busy === "save_group" ? "Đang lưu..." : "Lưu thay đổi"}
              </button>
            </div>
          </form>
        )}
      </section>

      {notice && (
        <div
          role="status"
          className="fixed bottom-20 left-4 right-4 z-40 mx-auto flex max-w-md items-start justify-between gap-2.5 rounded-xl border border-[var(--status-finalized)]/35 bg-[var(--status-finalized-soft)] px-4 py-3 text-sm font-medium text-[var(--status-finalized)] shadow-lg md:bottom-6"
        >
          <span className="break-words">{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Đóng thông báo"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg hover:bg-black/10"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="fixed bottom-20 left-4 right-4 z-40 mx-auto flex max-w-md items-start justify-between gap-2.5 rounded-xl border border-[var(--status-danger)]/35 bg-[var(--status-danger-soft)] px-4 py-3 text-sm text-[var(--status-danger)] shadow-lg md:bottom-6"
        >
          <span className="break-words">{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Đóng thông báo lỗi"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg hover:bg-black/10"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {isMember ? (
        <>
          <InviteLinkSection
            inviteUrl={inviteUrl}
            roomName={overview.group.name}
            isOwner={isOwner}
            copied={copied}
            canNativeShare={canNativeShare}
            busy={busy}
            onCopyInvite={() => void handleCopyInvite()}
            onNativeShare={() => void handleNativeShare()}
            onRotateInvite={() => void handleRotateInvite()}
            onRevokeInvite={() => void handleRevokeInvite()}
          />

          {isOwner && overview.group.visibility === "private" && (
            <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5 space-y-3">
              <div className="flex items-center gap-2">
                <KeyRound className="h-5 w-5 text-[var(--accent-brick)]" aria-hidden="true" />
                <h2 className="text-lg font-bold">Mật khẩu phòng riêng tư</h2>
              </div>
              <p className="text-xs text-[var(--ink-secondary)]">
                {overview.group.hasPassword
                  ? "Phòng đang được bảo vệ bằng mật khẩu. Bạn có thể đổi sang mật khẩu mới bên dưới."
                  : "Phòng này chưa đặt mật khẩu. Hãy đặt mật khẩu để người khác có thể mở khóa vào phòng từ sảnh."}
              </p>
              <form onSubmit={handleSaveRoomPassword} className="flex flex-col gap-2 sm:flex-row">
                <div className="relative flex-1">
                  <label htmlFor="edit-room-password" className="sr-only">
                    Mật khẩu phòng mới
                  </label>
                  <input
                    id="edit-room-password"
                    type={showNewRoomPassword ? "text" : "password"}
                    minLength={ROOM_PASSWORD_MIN_LENGTH}
                    maxLength={ROOM_PASSWORD_MAX_LENGTH}
                    value={newRoomPassword}
                    onChange={(e) => setNewRoomPassword(e.target.value)}
                    placeholder={`Mật khẩu mới (${ROOM_PASSWORD_MIN_LENGTH}–${ROOM_PASSWORD_MAX_LENGTH} ký tự)`}
                    className="min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] pr-12 pl-3.5 text-base sm:text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewRoomPassword((prev) => !prev)}
                    aria-label={showNewRoomPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                    aria-pressed={showNewRoomPassword}
                    className="absolute right-0.5 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)]"
                  >
                    {showNewRoomPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={busy === "save_password"}
                  className="min-h-11 rounded-xl bg-[var(--ink-primary)] px-4 text-sm font-semibold text-[var(--bg-paper)] hover:opacity-90 disabled:opacity-60"
                >
                  {busy === "save_password"
                    ? "Đang lưu..."
                    : overview.group.hasPassword
                      ? "Đổi mật khẩu"
                      : "Đặt mật khẩu"}
                </button>
              </form>
            </section>
          )}

          <MemberListSection
            members={overview.members}
            profile={profile}
            isOwner={isOwner}
            busy={busy}
            onRemoveMember={(uid, name) => void handleRemoveMember(uid, name)}
            onLeaveRoom={() => void handleLeaveRoom()}
          />

          {isOwner && (
            <section className="rounded-2xl border border-[var(--status-danger)]/30 bg-[var(--bg-surface)] p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <h2 className="text-base font-bold text-[var(--status-danger)]">Xóa phòng</h2>
                  <p className="text-xs text-[var(--ink-secondary)]">
                    Xóa vĩnh viễn phòng này cùng toàn bộ ảnh check-in, bình chọn và bình luận bên trong.
                  </p>
                </div>

                {!confirmDeleteOpen ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteOpen(true)}
                    className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl border border-[var(--status-danger)]/40 bg-[var(--status-danger-soft)] px-4 text-xs font-semibold text-[var(--status-danger)] hover:opacity-90"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Xóa phòng</span>
                  </button>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busy === "delete_room"}
                      onClick={() => void handleDeleteRoom()}
                      className="min-h-10 rounded-xl bg-[var(--status-danger-solid)] px-4 text-xs font-semibold text-white hover:bg-[var(--status-danger-solid-hover)] disabled:opacity-60"
                    >
                      {busy === "delete_room" ? "Đang xóa..." : "Xác nhận xóa vĩnh viễn"}
                    </button>
                    <button
                      type="button"
                      disabled={busy === "delete_room"}
                      onClick={() => setConfirmDeleteOpen(false)}
                      className="min-h-10 rounded-xl border border-[var(--border-strong)] px-3.5 text-xs font-semibold text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                    >
                      Hủy
                    </button>
                  </div>
                )}
              </div>
            </section>
          )}
        </>
      ) : (
        <section className="rounded-2xl border border-[var(--accent-brick)]/30 bg-[var(--bg-surface)] p-6 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--accent-brick-soft)] text-[var(--accent-brick)]">
            <Lock className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="mx-auto max-w-md space-y-1.5">
            <h2 className="text-lg font-bold">Tham gia phòng để xem danh sách thành viên</h2>
            <p className="text-sm text-[var(--ink-secondary)]">
              Danh sách thành viên và link mời chỉ hiển thị sau khi bạn tham gia phòng.
            </p>
          </div>
          {!remaining.expired && overview.group.visibility === "public" && (
            <button
              type="button"
              disabled={busy === "join"}
              onClick={handleJoinPublic}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[var(--accent-brick-solid)] px-6 text-sm font-semibold text-white hover:bg-[var(--accent-brick-solid-hover)] disabled:opacity-60"
            >
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              <span>{busy === "join" ? "Đang tham gia..." : "Tham gia phòng ngay"}</span>
            </button>
          )}
        </section>
      )}

      <AuthModal
        open={authOpen}
        title="Đăng nhập để tham gia phòng"
        onClose={() => setAuthOpen(false)}
        onBeforeOAuth={() => {
          savePendingAuthAction({ type: "join_room", groupId, source: "group" });
        }}
        onSuccess={async (loggedIn) => {
          setProfile(loggedIn);
          await fetch(`/api/groups/${groupId}/join`, { method: "POST" });
          await refreshOverview();
          router.refresh();
        }}
      />
    </div>
  );
}


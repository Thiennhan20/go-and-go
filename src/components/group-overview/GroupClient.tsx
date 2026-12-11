"use client";

import { Clock, Globe, Lock, UserPlus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { AuthModal } from "@/components/auth/AuthModal";
import { AvatarUploadButton } from "@/components/profile/AvatarUploadButton";
import {
  consumePendingAuthAction,
  type PendingAuthAction,
  savePendingAuthAction,
} from "@/lib/client/pending-auth-action";
import { formatRemaining24h, getSessionLabel } from "@/lib/domain/session-types";
import type { GroupOverviewPayload, Profile } from "@/lib/domain/types";
import { InviteLinkSection } from "./InviteLinkSection";
import { MemberListSection } from "./MemberListSection";
import { PollHistorySection } from "./PollHistorySection";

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
  const [displayName, setDisplayName] = useState(initialProfile?.displayName || "");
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
    } finally {
      setBusy(null);
    }
  }

  async function handleSaveGroupName(e: React.FormEvent) {
    e.preventDefault();
    if (!groupName.trim()) return;
    setBusy("save_group");
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/groups/${groupId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: groupName.trim() }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error?.message || "Không thể đổi tên phòng.");
        return;
      }
      await refreshOverview();
      router.refresh();
      setNotice("Đã cập nhật tên phòng.");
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
    } finally {
      setBusy(null);
    }
  }

  async function handleUpdateDisplayName(e: React.FormEvent) {
    e.preventDefault();
    if (!displayName.trim()) return;
    setBusy("save_profile");
    setError(null);
    try {
      const res = await fetch("/api/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName: displayName.trim() }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setError(json.error?.message || "Không thể cập nhật tên hiển thị.");
        return;
      }
      await refreshOverview();
      router.refresh();
      setNotice("Đã cập nhật tên hiển thị của bạn.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                  overview.group.visibility === "private"
                    ? "bg-[var(--ink-primary)] text-[var(--bg-paper)]"
                    : "bg-[var(--status-finalized-soft)] text-[var(--status-finalized)]"
                }`}
              >
                {overview.group.visibility === "private" ? (
                  <Lock className="h-3 w-3" aria-hidden="true" />
                ) : (
                  <Globe className="h-3 w-3" aria-hidden="true" />
                )}
                <span>{overview.group.visibility === "private" ? "Riêng tư" : "Công khai"}</span>
              </span>
              <span className="rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 text-xs font-semibold text-[var(--ink-secondary)]">
                {getSessionLabel(overview.group.sessionType)}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-brick-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--accent-brick)] tabular-nums">
                <Clock className="h-3 w-3" aria-hidden="true" />
                <span>{remaining.label}</span>
              </span>
            </div>

            <h1 className="text-2xl font-bold tracking-[-0.02em]">{overview.group.name}</h1>
            <p className="text-sm text-[var(--ink-secondary)]">
              {overview.members.length} thành viên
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
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--accent-brick)] px-4 text-xs font-semibold text-white hover:bg-[var(--accent-brick-hover)]"
              >
                <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{busy === "join" ? "Đang tham gia..." : "Tham gia phòng"}</span>
              </button>
            )}
            <Link
              href={`/groups/${groupId}/explore`}
              className="inline-flex min-h-10 items-center rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3.5 text-xs font-semibold hover:bg-[var(--bg-subtle)]"
            >
              Xem điểm hẹn ({overview.group.searchRadiusM} m)
            </Link>
          </div>
        </div>

        {isOwner && (
          <form onSubmit={handleSaveGroupName} className="mt-2 flex flex-col gap-2 sm:flex-row">
            <label htmlFor="edit-group-name" className="sr-only">
              Tên phòng
            </label>
            <input
              id="edit-group-name"
              type="text"
              maxLength={80}
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              className="min-h-11 flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-base sm:text-sm"
            />
            <button
              type="submit"
              disabled={busy === "save_group"}
              className="min-h-11 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-4 text-sm font-semibold hover:bg-[var(--bg-subtle)]"
            >
              {busy === "save_group" ? "Đang lưu..." : "Đổi tên phòng"}
            </button>
          </form>
        )}
      </section>

      {notice && (
        <div
          role="status"
          className="rounded-xl border border-[var(--status-finalized)]/30 bg-[var(--status-finalized-soft)] px-4 py-3 text-sm font-medium text-[var(--status-finalized)]"
        >
          {notice}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] px-4 py-3 text-sm text-[var(--status-danger)]"
        >
          {error}
        </div>
      )}

      {isMember && (
        <InviteLinkSection
          inviteUrl={inviteUrl}
          isOwner={isOwner}
          copied={copied}
          canNativeShare={canNativeShare}
          busy={busy}
          onCopyInvite={() => void handleCopyInvite()}
          onNativeShare={() => void handleNativeShare()}
          onRotateInvite={() => void handleRotateInvite()}
          onRevokeInvite={() => void handleRevokeInvite()}
        />
      )}

      <MemberListSection
        members={overview.members}
        profile={profile}
        isMember={isMember}
        isOwner={isOwner}
        busy={busy}
        onRemoveMember={(uid, name) => void handleRemoveMember(uid, name)}
      />

      <PollHistorySection groupId={groupId} history={overview.history} />

      {/* Hồ sơ cá nhân (chỉ khi đã đăng nhập) */}
      {profile && (
        <section className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5 space-y-4">
          <h2 className="text-base font-bold">Hồ sơ &amp; Ảnh đại diện của bạn</h2>
          <AvatarUploadButton
            profile={profile}
            onUpdated={async (updated) => {
              setProfile(updated);
              await refreshOverview();
              router.refresh();
            }}
          />
          <form onSubmit={handleUpdateDisplayName} className="flex flex-col gap-2 sm:flex-row">
            <label htmlFor="profile-name-edit" className="sr-only">
              Tên hiển thị
            </label>
            <input
              id="profile-name-edit"
              type="text"
              maxLength={50}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="min-h-11 flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-base sm:text-sm"
            />
            <button
              type="submit"
              disabled={busy === "save_profile"}
              className="min-h-11 rounded-xl bg-[var(--ink-primary)] px-4 text-sm font-semibold text-[var(--bg-paper)]"
            >
              {busy === "save_profile" ? "Đang lưu..." : "Lưu tên"}
            </button>
          </form>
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
          setDisplayName(loggedIn.displayName || "");
          await fetch(`/api/groups/${groupId}/join`, { method: "POST" });
          await refreshOverview();
          router.refresh();
        }}
      />
    </div>
  );
}


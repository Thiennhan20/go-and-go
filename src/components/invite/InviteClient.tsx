"use client";

import { AlertTriangle, ArrowRight, CheckCircle2, Clock, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ThemeControls } from "@/components/theme/ThemeControls";
import { BrandMark } from "@/components/ui/BrandMark";
import { trackEvent } from "@/lib/analytics/client";
import type { InvitePreview, Profile } from "@/lib/domain/types";

interface InviteClientProps {
  token: string;
  preview: InvitePreview;
  profile: Profile | null;
}

export function InviteClient({ token, preview, profile }: InviteClientProps) {
  const router = useRouter();
  const [displayName, setDisplayName] = useState(profile?.displayName || "");
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleJoin() {
    if (joining) return;
    setJoining(true);
    setError(null);
    try {
      if (profile && !profile.displayName.trim()) {
        if (!displayName.trim()) {
          setError("Vui lòng nhập tên hiển thị trước khi vào phòng.");
          setJoining(false);
          return;
        }
        const nameRes = await fetch("/api/auth/me", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ displayName: displayName.trim() }),
        });
        if (!nameRes.ok) {
          setError("Không thể lưu tên hiển thị.");
          setJoining(false);
          return;
        }
      }

      const res = await fetch(`/api/invites/${encodeURIComponent(token)}`, {
        method: "POST",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error?.message || "Không thể tham gia phòng từ link này.");
        setJoining(false);
        return;
      }

      trackEvent("room_joined", { via: "invite" });
      router.push(`/groups/${data.groupId}/today`);
    } catch {
      setError("Mất kết nối. Vui lòng thử lại.");
      setJoining(false);
    }
  }

  const roomLabel = preview.groupName?.trim() || "phòng";

  return (
    <div className="min-h-dvh bg-[var(--bg-paper)] px-4 py-10 text-[var(--ink-primary)]">
      <div className="mx-auto max-w-md space-y-6">
        <header className="flex items-center justify-between gap-2">
          <Link href="/" className="flex min-h-11 items-center gap-2.5 rounded-xl px-1">
            <BrandMark className="h-9 w-9" />
            <span className="text-lg font-bold tracking-[-0.02em]">Đi Đâu Đây</span>
          </Link>
          <ThemeControls />
        </header>

        <main>
          {preview.status !== "valid" ? (
            <div className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-6 text-center space-y-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--status-warning-soft)] text-[var(--status-warning)]">
                {preview.status === "expired" ? (
                  <Clock className="h-6 w-6" aria-hidden="true" />
                ) : (
                  <AlertTriangle className="h-6 w-6" aria-hidden="true" />
                )}
              </div>
              <div className="space-y-1.5">
                <h1 className="text-xl font-bold">
                  {preview.status === "expired" && "Lời mời đã hết hạn"}
                  {preview.status === "revoked" && "Lời mời đã bị thu hồi"}
                  {preview.status === "not_found" && "Không tìm thấy lời mời"}
                </h1>
                <p className="text-sm text-[var(--ink-secondary)]">
                  {preview.status === "expired" &&
                    `Link mời vào ${roomLabel} đã quá hạn sử dụng. Hãy nhắn chủ phòng tạo link mời mới.`}
                  {preview.status === "revoked" &&
                    `Chủ phòng ${roomLabel} đã thu hồi link mời này. Hãy xin link mời mới để tham gia.`}
                  {preview.status === "not_found" &&
                    "Link mời này không đúng hoặc không còn tồn tại. Vui lòng kiểm tra lại tin nhắn từ bạn bè."}
                </p>
              </div>
              <div className="pt-2">
                <Link
                  href="/"
                  className="inline-flex min-h-11 items-center justify-center rounded-xl bg-[var(--ink-primary)] px-5 text-sm font-semibold text-[var(--bg-paper)]"
                >
                  Về trang chủ
                </Link>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-6 space-y-5">
              <div className="space-y-2 text-center">
                <div className="mx-auto inline-flex items-center gap-1.5 rounded-full bg-[var(--status-finalized-soft)] px-3 py-1 text-xs font-semibold text-[var(--status-finalized)]">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Lời mời đang mở</span>
                </div>
                <h1 className="break-words text-2xl font-bold tracking-[-0.02em]">
                  {preview.groupName}
                </h1>
                <p className="inline-flex items-center gap-1.5 text-sm text-[var(--ink-secondary)]">
                  <Users className="h-4 w-4" aria-hidden="true" />
                  <span>Hiện có {preview.memberCount} thành viên</span>
                </p>
              </div>

              {!profile ? (
                <div className="space-y-3 pt-2">
                  <p className="text-center text-sm text-[var(--ink-secondary)]">
                    Đăng nhập hoặc đăng ký (xác nhận email để kích hoạt), hệ thống sẽ đưa bạn vào
                    thẳng phòng này.
                  </p>
                  <Link
                    href={`/login?next=${encodeURIComponent(`/invite/${token}`)}`}
                    className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent-brick-solid)] px-5 text-sm font-semibold text-white hover:bg-[var(--accent-brick-solid-hover)]"
                  >
                    <span>Đăng nhập để tham gia phòng</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </div>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleJoin();
                  }}
                  className="space-y-4"
                >
                  {!profile.displayName.trim() && (
                    <div>
                      <label htmlFor="invite-display-name" className="block text-sm font-semibold">
                        Tên hiển thị của bạn trong phòng
                      </label>
                      <input
                        id="invite-display-name"
                        type="text"
                        required
                        maxLength={50}
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder="Nhập tên hiển thị của bạn"
                        className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-base sm:text-sm"
                      />
                    </div>
                  )}

                  {error && (
                    <div
                      role="alert"
                      className="rounded-xl border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] px-3.5 py-2.5 text-sm text-[var(--status-danger)]"
                    >
                      {error}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={joining}
                    className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent-brick-solid)] px-5 text-sm font-semibold text-white hover:bg-[var(--accent-brick-solid-hover)] disabled:opacity-60"
                  >
                    <span>{joining ? "Đang tham gia..." : "Tham gia phòng và xem hoạt động"}</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </form>
              )}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

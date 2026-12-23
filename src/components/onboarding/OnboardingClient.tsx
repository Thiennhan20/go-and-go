"use client";

import { ArrowRight, Loader2, PlusCircle, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CreateRoomModal } from "@/components/rooms/CreateRoomModal";
import { ThemeControls } from "@/components/theme/ThemeControls";
import { BrandMark } from "@/components/ui/BrandMark";
import type { GroupSummary, Profile } from "@/lib/domain/types";

interface OnboardingClientProps {
  profile: Profile;
  existingGroups: GroupSummary[];
  nextPath?: string | null;
}

export function OnboardingClient({
  profile,
  existingGroups,
  nextPath = null,
}: OnboardingClientProps) {
  const router = useRouter();
  const [displayName, setDisplayName] = useState(profile.displayName || "");
  const [inviteInput, setInviteInput] = useState("");
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [savingName, setSavingName] = useState(false);
  const [nameSaved, setNameSaved] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [openingCreate, setOpeningCreate] = useState(false);
  const [createModalOpen, setCreateModalOpen] = useState(false);

  async function handleSaveName(e: React.FormEvent) {
    e.preventDefault();
    if (!displayName.trim()) {
      setNameError("Vui lòng nhập tên hiển thị.");
      return;
    }
    setSavingName(true);
    setNameError(null);
    setNameSaved(false);
    try {
      const res = await fetch("/api/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName: displayName.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNameError(data.error?.message || "Không thể lưu tên.");
        return;
      }
      if (nextPath) {
        router.push(nextPath);
        router.refresh();
        return;
      }
      setNameSaved(true);
      router.refresh();
    } catch {
      setNameError("Mất kết nối. Vui lòng thử lại.");
    } finally {
      setSavingName(false);
    }
  }

  async function handleOpenCreateModal() {
    if (openingCreate) return;
    setNameError(null);
    if (displayName.trim() && displayName.trim() !== profile.displayName) {
      setOpeningCreate(true);
      try {
        await fetch("/api/auth/me", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ displayName: displayName.trim() }),
        });
      } catch {
        // Tiếp tục mở hộp thoại tạo phòng
      } finally {
        setOpeningCreate(false);
      }
    }
    setCreateModalOpen(true);
  }

  function handleJoinByInput(e: React.FormEvent) {
    e.preventDefault();
    const raw = inviteInput.trim();
    if (!raw) {
      setInviteError("Vui lòng dán link hoặc mã mời trước khi mở.");
      return;
    }
    setInviteError(null);
    const match = raw.match(/\/invite\/([^/?#]+)/);
    const token = match ? match[1] : raw;
    router.push(`/invite/${encodeURIComponent(token)}`);
  }

  return (
    <div className="min-h-dvh bg-[var(--bg-paper)] px-4 py-8 text-[var(--ink-primary)]">
      <div className="mx-auto max-w-xl space-y-6">
        <header className="flex items-center justify-between gap-2">
          <Link href="/" className="flex min-h-11 items-center gap-2.5 rounded-xl px-1">
            <BrandMark className="h-9 w-9" />
            <span className="text-base font-bold tracking-[-0.02em]">Đi Đâu Đây</span>
          </Link>
          <div className="flex items-center gap-2.5">
            <span className="hidden max-w-[180px] truncate text-xs text-[var(--ink-muted)] sm:inline">
              {profile.email}
            </span>
            <ThemeControls />
          </div>
        </header>

        <main className="space-y-6">
          <div className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
            <h1 className="text-xl font-bold">Chào mừng bạn tới Đi Đâu Đây</h1>
            <form
              onSubmit={handleSaveName}
              className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end"
            >
              <div className="flex-1">
                <label htmlFor="onb-name" className="block text-sm font-semibold">
                  Tên hiển thị của bạn
                </label>
                <input
                  id="onb-name"
                  type="text"
                  required
                  maxLength={50}
                  value={displayName}
                  onChange={(e) => {
                    setDisplayName(e.target.value);
                    if (nameSaved) setNameSaved(false);
                    if (nameError) setNameError(null);
                  }}
                  placeholder="Nhập tên để bạn bè nhận ra"
                  className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-base sm:text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={savingName}
                className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-4 text-sm font-semibold disabled:opacity-60 ${
                  nextPath
                    ? "bg-[var(--accent-brick-solid)] text-white hover:bg-[var(--accent-brick-solid-hover)]"
                    : "border border-[var(--border-strong)] bg-[var(--bg-paper)] text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
                }`}
              >
                {savingName && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                <span>{savingName ? "Đang lưu..." : nextPath ? "Lưu tên & tiếp tục" : "Lưu tên"}</span>
              </button>
            </form>
            {nameSaved && (
              <p
                role="status"
                className="mt-2.5 text-xs font-semibold text-[var(--status-finalized)]"
              >
                Đã lưu tên hiển thị.
              </p>
            )}
            {nameError && (
              <p role="alert" className="mt-2.5 text-xs font-medium text-[var(--status-danger)]">
                {nameError}
              </p>
            )}
            {nextPath && (
              <p className="mt-2.5 text-xs text-[var(--ink-secondary)]">
                Sau khi lưu tên hiển thị, bạn sẽ được đưa trở lại trang trước đó ngay.
              </p>
            )}
          </div>

          {existingGroups.length > 0 && (
            <div className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5">
              <h2 className="text-base font-bold">Phòng bạn đang tham gia</h2>
              <div className="mt-3 space-y-2">
                {existingGroups.map((item) => (
                  <Link
                    key={item.group.id}
                    href={`/groups/${item.group.id}/today`}
                    className="flex min-h-12 items-center justify-between gap-3 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] px-4 py-2.5 hover:bg-[var(--bg-subtle)]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold">{item.group.name}</div>
                      <div className="text-xs text-[var(--ink-muted)] tabular-nums">
                        {item.memberCount} thành viên ·{" "}
                        {item.role === "owner" ? "Chủ phòng" : "Thành viên"}
                      </div>
                    </div>
                    <ArrowRight
                      className="h-4 w-4 shrink-0 text-[var(--accent-brick)]"
                      aria-hidden="true"
                    />
                  </Link>
                ))}
              </div>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col justify-between rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5 space-y-4">
              <div className="space-y-2">
                <div className="flex items-center gap-2 font-bold">
                  <PlusCircle className="h-5 w-5 text-[var(--accent-brick)]" aria-hidden="true" />
                  <h2>Tạo phòng 24h mới</h2>
                </div>
                <p className="text-xs leading-relaxed text-[var(--ink-secondary)]">
                  Chọn ảnh bìa và vị trí hiện tại để mở phòng mới trong 24 giờ, mọi người có thể tham
                  gia và chia sẻ ảnh cùng bạn.
                </p>
              </div>
              <button
                type="button"
                disabled={openingCreate}
                onClick={() => void handleOpenCreateModal()}
                className={`inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl px-4 text-sm font-semibold disabled:opacity-60 ${
                  nextPath
                    ? "border border-[var(--border-strong)] bg-[var(--bg-paper)] text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
                    : "bg-[var(--accent-brick-solid)] text-white hover:bg-[var(--accent-brick-solid-hover)]"
                }`}
              >
                {openingCreate && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                <span>{openingCreate ? "Đang mở..." : "Mở biểu mẫu tạo phòng"}</span>
              </button>
            </div>

            <form
              onSubmit={handleJoinByInput}
              className="flex flex-col justify-between rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-5 space-y-3"
            >
              <div className="space-y-3">
                <div className="flex items-center gap-2 font-bold">
                  <Users className="h-5 w-5 text-[var(--status-finalized)]" aria-hidden="true" />
                  <h2>Tham gia bằng link mời</h2>
                </div>
                <p className="text-xs text-[var(--ink-secondary)]">
                  Dán link mời bạn bè gửi qua Zalo hoặc nhập mã mời để vào phòng ngay.
                </p>
                <div>
                  <label
                    htmlFor="invite-token-input"
                    className="block text-xs font-semibold text-[var(--ink-secondary)]"
                  >
                    Link hoặc mã mời
                  </label>
                  <input
                    id="invite-token-input"
                    type="text"
                    value={inviteInput}
                    onChange={(e) => {
                      setInviteInput(e.target.value);
                      if (inviteError) setInviteError(null);
                    }}
                    placeholder="Dán link lời mời hoặc mã phòng tại đây..."
                    className="mt-1 min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-base sm:text-sm"
                  />
                  {inviteError && (
                    <p role="alert" className="mt-1.5 text-xs font-medium text-[var(--status-danger)]">
                      {inviteError}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="submit"
                className="min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-4 text-sm font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
              >
                Mở lời mời
              </button>
            </form>
          </div>
        </main>
      </div>

      <CreateRoomModal
        open={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        onCreated={(group) => {
          router.push(`/groups/${group.id}/today`);
          router.refresh();
        }}
      />
    </div>
  );
}

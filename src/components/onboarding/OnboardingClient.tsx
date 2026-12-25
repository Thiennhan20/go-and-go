"use client";

import { ArrowLeft, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ThemeControls } from "@/components/theme/ThemeControls";
import { BrandMark } from "@/components/ui/BrandMark";
import type { Profile } from "@/lib/domain/types";

interface OnboardingClientProps {
  profile: Profile;
  nextPath?: string | null;
}

export function OnboardingClient({
  profile,
  nextPath = null,
}: OnboardingClientProps) {
  const router = useRouter();
  const [displayName, setDisplayName] = useState(profile.displayName || "");
  const [savingName, setSavingName] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const hasExistingName = Boolean(profile.displayName?.trim());

  async function handleSaveName(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = displayName.trim();
    if (!trimmed) {
      setNameError("Vui lòng nhập tên hiển thị.");
      return;
    }
    setSavingName(true);
    setNameError(null);
    try {
      const res = await fetch("/api/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName: trimmed }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNameError(data.error?.message || "Không thể lưu tên.");
        return;
      }
      router.push(nextPath || "/");
      router.refresh();
    } catch {
      setNameError("Mất kết nối. Vui lòng thử lại.");
    } finally {
      setSavingName(false);
    }
  }

  return (
    <div className="min-h-dvh bg-[var(--bg-paper)] px-4 py-8 text-[var(--ink-primary)]">
      <div className="mx-auto max-w-md space-y-6">
        <header className="flex items-center justify-between gap-2">
          <Link href="/" className="flex min-h-11 items-center gap-2 rounded-xl px-1">
            <BrandMark className="h-8 w-8" />
            <span className="text-sm font-bold tracking-[-0.02em]">Đi Đâu Đây</span>
          </Link>
          <div className="flex items-center gap-2">
            <span className="hidden max-w-[160px] truncate text-xs text-[var(--ink-muted)] sm:inline">
              {profile.email}
            </span>
            <ThemeControls />
          </div>
        </header>

        <main className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-6 space-y-5">
          <div className="space-y-1.5">
            <h1 className="text-2xl font-bold tracking-[-0.02em]">Đặt tên hiển thị</h1>
            <p className="text-sm text-[var(--ink-secondary)]">
              Tên này sẽ hiển thị khi bạn tạo phòng, đăng ảnh và bình luận cùng bạn bè.
            </p>
          </div>

          <form onSubmit={handleSaveName} className="space-y-4">
            <div>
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
                  if (nameError) setNameError(null);
                }}
                placeholder="Nhập tên để bạn bè nhận ra"
                className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-base sm:text-sm"
              />
            </div>

            {nameError && (
              <p role="alert" className="text-xs font-medium text-[var(--status-danger)]">
                {nameError}
              </p>
            )}

            <button
              type="submit"
              disabled={savingName}
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent-brick-solid)] px-4 text-sm font-semibold text-white hover:bg-[var(--accent-brick-solid-hover)] disabled:opacity-60"
            >
              {savingName && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              <span>{savingName ? "Đang lưu..." : "Lưu tên & tiếp tục"}</span>
            </button>
          </form>

          {hasExistingName && (
            <div className="border-t border-[var(--border-paper)] pt-4 text-center">
              <Link
                href="/"
                className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Về phòng chờ</span>
              </Link>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

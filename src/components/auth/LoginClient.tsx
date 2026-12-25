"use client";

import { ArrowLeft, LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { ThemeControls } from "@/components/theme/ThemeControls";
import { BrandMark } from "@/components/ui/BrandMark";
import { clearPendingAuthAction } from "@/lib/client/pending-auth-action";
import type { Profile } from "@/lib/domain/types";
import { AuthFormFlow } from "./AuthFormFlow";
import { type AuthMode, useAuthFlow } from "./useAuthFlow";

const AUTH_ERROR_MESSAGES: Record<string, string> = {
  pkce_mismatch:
    "Link xác nhận cần được mở trên cùng trình duyệt bạn vừa đăng ký. Vui lòng thử gửi lại email.",
  link_expired: "Link xác nhận đã hết hạn hoặc đã được sử dụng. Vui lòng yêu cầu lại.",
  missing_code: "Link xác nhận không hợp lệ hoặc bị thiếu mã.",
  email_not_verified: "Tài khoản chưa xác nhận email kích hoạt.",
  oauth_cancelled: "Bạn đã hủy đăng nhập bằng Google.",
  oauth_failed:
    "Không thể đăng nhập bằng Google lúc này. Vui lòng thử lại hoặc dùng email và mật khẩu.",
  oauth_not_configured:
    "Tính năng đăng nhập Google tạm chưa sẵn sàng. Vui lòng dùng Email và mật khẩu.",
  account_banned:
    "Tài khoản của bạn đang bị tạm khóa bởi quản trị viên. Vui lòng liên hệ hỗ trợ.",
  registrations_disabled:
    "Hệ thống đang tạm khóa đăng ký tài khoản mới. Vui lòng quay lại sau.",
  not_configured: "Hệ thống đang tạm bảo trì kết nối xác thực. Vui lòng thử lại sau.",
};

function LoginFormInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [redirectingToAdmin, setRedirectingToAdmin] = useState(false);
  const rawNext = searchParams.get("next") || "/";
  const safeNext = rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "/";
  const authErrorCode = searchParams.get("auth_error");
  const initialMode: AuthMode = searchParams.get("mode") === "reset" ? "reset" : "login";
  const initialError = authErrorCode
    ? AUTH_ERROR_MESSAGES[authErrorCode] || "Xác thực không thành công, vui lòng thử lại."
    : null;

  useEffect(() => {
    if (authErrorCode) {
      clearPendingAuthAction();
    }
  }, [authErrorCode]);

  const handleSignedIn = useCallback(
    (profile?: Profile) => {
      if (profile?.isAdmin) {
        clearPendingAuthAction();
        setRedirectingToAdmin(true);
        router.replace("/admin");
        return;
      }
      router.push(safeNext);
      router.refresh();
    },
    [router, safeNext],
  );

  const flow = useAuthFlow({
    active: true,
    initialMode,
    initialError,
    getNextPath: () => safeNext,
    onSignedIn: handleSignedIn,
  });

  const { mode, email } = flow;

  return (
    <div className="min-h-dvh bg-[var(--bg-paper)] px-4 py-8 text-[var(--ink-primary)]">
      <div className="mx-auto max-w-md space-y-6">
        <header className="flex items-center justify-between gap-2">
          <Link href="/" className="flex min-h-11 items-center gap-2 rounded-xl px-1">
            <BrandMark className="h-8 w-8" />
            <span className="text-sm font-bold tracking-[-0.02em]">Đi Đâu Đây</span>
          </Link>
          <div className="flex items-center gap-2">
            <ThemeControls />
            <Link
              href="/"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Phòng chờ</span>
            </Link>
          </div>
        </header>

        <main className="rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-6">
          {redirectingToAdmin ? (
            <div
              role="status"
              className="flex flex-col items-center justify-center gap-3 py-12 text-sm font-medium text-[var(--ink-secondary)]"
            >
              <LoaderCircle className="h-6 w-6 animate-spin text-[var(--accent-brick)]" aria-hidden="true" />
              <span>Đang mở trang quản trị…</span>
            </div>
          ) : (
            <>
              <h1 className="text-2xl font-bold tracking-[-0.02em]">
                {mode === "login" && "Đăng nhập"}
                {mode === "register" && "Đăng ký tài khoản"}
                {mode === "verify_notice" && "Xác nhận email kích hoạt"}
                {mode === "forgot" && "Quên mật khẩu"}
                {mode === "reset" && "Đặt mật khẩu mới"}
                {mode === "name" && "Đặt tên hiển thị"}
              </h1>
              {mode !== "login" && mode !== "register" && (
                <p className="mt-1.5 text-sm text-[var(--ink-secondary)]">
                  {mode === "verify_notice" && `Đã gửi email kích hoạt tới ${email}.`}
                  {mode === "forgot" &&
                    "Nhập email đã đăng ký để nhận link đặt lại mật khẩu qua hộp thư."}
                  {mode === "reset" && "Nhập mật khẩu mới cho tài khoản của bạn."}
                  {mode === "name" &&
                    "Tên này sẽ hiển thị khi bạn tạo phòng, đăng ảnh và bình luận."}
                </p>
              )}

              <AuthFormFlow idPrefix="page" flow={flow} googleNextPath={safeNext} />
            </>
          )}
        </main>
      </div>
    </div>
  );
}

export function LoginClient() {
  return (
    <Suspense
      fallback={
        <div
          role="status"
          aria-label="Đang tải trang đăng nhập"
          className="min-h-dvh bg-[var(--bg-paper)] px-4 py-8"
        >
          <div className="mx-auto max-w-md space-y-6 motion-safe:animate-pulse">
            <div className="flex items-center justify-between">
              <div className="h-8 w-28 rounded-xl bg-[var(--bg-subtle)]" />
              <div className="h-9 w-24 rounded-xl bg-[var(--bg-subtle)]" />
            </div>
            <div className="space-y-4 rounded-2xl border border-[var(--border-paper)] bg-[var(--bg-surface)] p-6">
              <div className="h-7 w-32 rounded-lg bg-[var(--bg-subtle)]" />
              <div className="h-11 w-full rounded-xl bg-[var(--bg-subtle)]" />
              <div className="h-11 w-full rounded-xl bg-[var(--bg-subtle)]" />
              <div className="h-11 w-full rounded-xl bg-[var(--bg-subtle)]" />
            </div>
          </div>
        </div>
      }
    >
      <LoginFormInner />
    </Suspense>
  );
}


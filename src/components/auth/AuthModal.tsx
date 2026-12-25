"use client";

import { LoaderCircle, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { ModalFrame } from "@/components/ui/ModalFrame";
import { clearPendingAuthAction } from "@/lib/client/pending-auth-action";
import { useBodyScrollLock } from "@/lib/client/use-body-scroll-lock";
import type { Profile } from "@/lib/domain/types";
import { AuthFormFlow } from "./AuthFormFlow";
import { AuthProfileContext } from "./AuthProfileContext";
import { useAuthFlow } from "./useAuthFlow";

export { AuthProfileContext, useAuthProfileUpdater } from "./AuthProfileContext";

interface AuthModalProps {
  open: boolean;
  title?: string;
  onClose: () => void;
  onSuccess: (profile: Profile) => void | Promise<void>;
  onBeforeOAuth?: () => void;
}

export function AuthModal({
  open,
  title = "Đăng nhập để tham gia",
  onClose,
  onSuccess,
  onBeforeOAuth,
}: AuthModalProps) {
  const router = useRouter();
  const onSuccessRef = useRef(onSuccess);
  const onCloseRef = useRef(onClose);
  const updateProfile = useContext(AuthProfileContext);
  const [redirectingToAdmin, setRedirectingToAdmin] = useState(false);

  useBodyScrollLock(open);

  useEffect(() => {
    onSuccessRef.current = onSuccess;
    onCloseRef.current = onClose;
  }, [onSuccess, onClose]);

  const handleSignedIn = useCallback(
    async (profile?: Profile) => {
      if (profile?.isAdmin) {
        clearPendingAuthAction();
        updateProfile?.(profile);
        setRedirectingToAdmin(true);
        router.replace("/admin");
        return;
      }
      if (profile) {
        updateProfile?.(profile);
        await onSuccessRef.current(profile);
      }
      onCloseRef.current();
    },
    [router, updateProfile],
  );

  const flow = useAuthFlow({
    active: open,
    getNextPath: () =>
      typeof window !== "undefined" ? `${window.location.pathname}${window.location.search}` : "/",
    onSignedIn: handleSignedIn,
  });

  const { resetAll, mode, email } = flow;
  useEffect(() => {
    if (!open) {
      setRedirectingToAdmin(false);
      resetAll("login", null);
    }
  }, [open, resetAll]);

  if (!open) return null;

  return (
    <ModalFrame
      titleId="auth-modal-title"
      onClose={onClose}
      disableDismiss={redirectingToAdmin}
    >
      <header className="modal-header items-center border-b border-[var(--border-paper)] pb-3">
        <div>
          <h2 id="auth-modal-title" className="text-lg font-bold text-[var(--ink-primary)]">
            {redirectingToAdmin
              ? "Đang chuyển hướng"
              : mode === "login"
                ? title
                : mode === "register"
                  ? "Tạo tài khoản mới"
                  : mode === "verify_notice"
                    ? "Xác nhận email để kích hoạt"
                    : mode === "forgot"
                      ? "Đặt lại mật khẩu"
                      : "Đặt tên hiển thị"}
          </h2>
          {!redirectingToAdmin && mode !== "login" && mode !== "register" && (
            <p className="mt-1 text-sm text-[var(--ink-secondary)]">
              {mode === "verify_notice" && `Đã gửi email kích hoạt tới ${email}.`}
              {mode === "forgot" && "Nhập email bạn đã dùng đăng ký để nhận link tạo mật khẩu mới."}
              {mode === "name" && "Tên này sẽ hiện trên phòng chờ và ảnh bạn đăng."}
            </p>
          )}
        </div>
        <button
          type="button"
          disabled={redirectingToAdmin}
          onClick={onClose}
          aria-label="Đóng cửa sổ đăng nhập"
          className="flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-xl text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </header>
      <div className="modal-content flex-1 overflow-y-auto pt-2">
        {redirectingToAdmin ? (
          <div
            role="status"
            className="flex flex-col items-center justify-center gap-3 py-10 text-sm font-medium text-[var(--ink-secondary)]"
          >
            <LoaderCircle className="h-6 w-6 animate-spin text-[var(--accent-brick)]" aria-hidden="true" />
            <span>Đang mở trang quản trị…</span>
          </div>
        ) : (
          <AuthFormFlow
            idPrefix="modal"
            flow={flow}
            emailLabel="Email"
            compact
            onBeforeOAuth={onBeforeOAuth}
          />
        )}
      </div>
    </ModalFrame>
  );
}

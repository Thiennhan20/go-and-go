"use client";

import { X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useRef } from "react";
import { ModalFrame } from "@/components/ui/ModalFrame";
import { useBodyScrollLock } from "@/lib/client/use-body-scroll-lock";
import type { Profile } from "@/lib/domain/types";
import { AuthFormFlow } from "./AuthFormFlow";
import { useAuthFlow } from "./useAuthFlow";

interface AuthModalProps {
  open: boolean;
  title?: string;
  subtitle?: string;
  onClose: () => void;
  onSuccess: (profile: Profile) => void | Promise<void>;
  onBeforeOAuth?: () => void;
}

export const AuthProfileContext = createContext<((profile: Profile) => void) | null>(null);

export function AuthModal({
  open,
  title = "Đăng nhập để tham gia",
  onClose,
  onSuccess,
  onBeforeOAuth,
}: AuthModalProps) {
  const onSuccessRef = useRef(onSuccess);
  const onCloseRef = useRef(onClose);
  const updateProfile = useContext(AuthProfileContext);

  useBodyScrollLock(open);

  useEffect(() => {
    onSuccessRef.current = onSuccess;
    onCloseRef.current = onClose;
  }, [onSuccess, onClose]);

  const handleSignedIn = useCallback(
    async (profile?: Profile) => {
      if (profile) {
        updateProfile?.(profile);
        await onSuccessRef.current(profile);
      }
      onCloseRef.current();
    },
    [updateProfile],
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
      resetAll("login", null);
    }
  }, [open, resetAll]);

  if (!open) return null;

  return (
    <ModalFrame titleId="auth-modal-title">
      <header className="modal-header">
        <div>
          <h2 id="auth-modal-title" className="text-lg font-bold text-[var(--ink-primary)]">
            {mode === "login" && title}
            {mode === "register" && "Tạo tài khoản mới"}
            {mode === "verify_notice" && "Xác nhận email để kích hoạt"}
            {mode === "forgot" && "Đặt lại mật khẩu"}
            {mode === "name" && "Đặt tên hiển thị"}
          </h2>
          {mode !== "login" && mode !== "register" && (
            <p className="mt-1 text-sm text-[var(--ink-secondary)]">
              {mode === "verify_notice" && `Đã gửi email kích hoạt tới ${email}.`}
              {mode === "forgot" && "Nhập email bạn đã dùng đăng ký để nhận link tạo mật khẩu mới."}
              {mode === "name" && "Tên này sẽ hiện trên phòng chờ và ảnh bạn đăng."}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng cửa sổ đăng nhập"
          className="flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-xl text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </header>
      <div className="modal-content overflow-y-auto">
        <AuthFormFlow
          idPrefix="modal"
          flow={flow}
          emailLabel="Email"
          compact
          onBeforeOAuth={onBeforeOAuth}
        />
      </div>
    </ModalFrame>
  );
}

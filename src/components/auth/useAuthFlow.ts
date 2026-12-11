"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Profile } from "@/lib/domain/types";

export type AuthMode = "login" | "register" | "verify_notice" | "forgot" | "reset" | "name";

export function validateClientPassword(pw: string): string | null {
  if (pw.length < 8) return "Mật khẩu cần tối thiểu 8 ký tự.";
  if (pw.length > 128) return "Mật khẩu tối đa 128 ký tự.";
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) {
    return "Mật khẩu cần có ít nhất 1 chữ cái và 1 chữ số.";
  }
  return null;
}

interface UseAuthFlowOptions {
  active: boolean;
  initialMode?: AuthMode;
  initialError?: string | null;
  getNextPath: () => string;
  onSignedIn: (profile?: Profile) => void | Promise<void>;
}

export function useAuthFlow({
  active,
  initialMode = "login",
  initialError = null,
  getNextPath,
  onSignedIn,
}: UseAuthFlowOptions) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [checkingSession, setCheckingSession] = useState(false);
  const [resending, setResending] = useState(false);
  const [needsVerificationHelp, setNeedsVerificationHelp] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(initialError);

  const checkingRef = useRef(false);
  const onSignedInRef = useRef(onSignedIn);
  const getNextPathRef = useRef(getNextPath);

  useEffect(() => {
    onSignedInRef.current = onSignedIn;
    getNextPathRef.current = getNextPath;
  }, [onSignedIn, getNextPath]);

  const resetAll = useCallback((nextInitialMode: AuthMode = "login", nextError: string | null = null) => {
    setMode(nextInitialMode);
    setEmail("");
    setPassword("");
    setConfirmPassword("");
    setDisplayName("");
    setShowPassword(false);
    setLoading(false);
    setCheckingSession(false);
    setResending(false);
    setNeedsVerificationHelp(false);
    setNotice(null);
    setError(nextError);
    checkingRef.current = false;
  }, []);

  const switchTab = useCallback((nextTab: "login" | "register") => {
    setMode(nextTab);
    setPassword("");
    setConfirmPassword("");
    setError(null);
    setNotice(null);
    setNeedsVerificationHelp(false);
  }, []);

  const openForgot = useCallback(() => {
    setMode("forgot");
    setError(null);
    setNotice(null);
  }, []);

  const checkSession = useCallback(async (manual: boolean) => {
    if (checkingRef.current) return;
    checkingRef.current = true;
    if (manual) {
      setCheckingSession(true);
      setError(null);
    }
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      if (!res.ok) {
        if (manual) {
          setError(
            "Chưa thấy phiên kích hoạt. Hãy mở hộp thư (kiểm tra thêm Spam/Quảng cáo) và bấm link xác nhận trong email trước nhé.",
          );
        }
        return;
      }
      const data = await res.json();
      const profile = data.profile as Profile | null;
      if (!profile) {
        if (manual) {
          setError("Vui lòng bấm link xác nhận trong email trước khi tiếp tục.");
        }
        return;
      }
      if (!profile.displayName?.trim()) {
        setMode("name");
        setError(null);
        return;
      }
      await onSignedInRef.current(profile);
    } catch {
      if (manual) {
        setError("Lỗi kết nối khi kiểm tra kích hoạt tài khoản.");
      }
    } finally {
      checkingRef.current = false;
      if (manual) {
        setCheckingSession(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!active || mode !== "verify_notice") return;

    function handleFocus() {
      void checkSession(false);
    }

    function handleVisibility() {
      if (document.visibilityState === "visible") {
        void checkSession(false);
      }
    }

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [active, mode, checkSession]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setNotice(null);
    setNeedsVerificationHelp(false);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.error?.code === "EMAIL_NOT_VERIFIED") {
          setNeedsVerificationHelp(true);
        }
        setError(data.error?.message || "Email hoặc mật khẩu chưa đúng.");
        return;
      }
      if (data.needsDisplayName) {
        setMode("name");
        return;
      }
      await onSignedInRef.current(data.profile as Profile);
    } catch {
      setError("Lỗi kết nối. Vui lòng thử lại.");
    } finally {
      setLoading(false);
    }
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!displayName.trim()) {
      setError("Vui lòng nhập tên hiển thị của bạn.");
      return;
    }
    const pwErr = validateClientPassword(password);
    if (pwErr) {
      setError(pwErr);
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          password,
          displayName: displayName.trim(),
          next: getNextPathRef.current(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error?.message || "Không thể đăng ký tài khoản lúc này.");
        return;
      }
      setPassword("");
      setConfirmPassword("");
      setMode("verify_notice");
    } catch {
      setError("Lỗi kết nối. Vui lòng thử lại.");
    } finally {
      setLoading(false);
    }
  }

  async function handleResendVerification() {
    if (!email.trim()) return;
    setResending(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, next: getNextPathRef.current() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error?.message || "Không thể gửi lại email kích hoạt.");
        return;
      }
      setNotice(`Đã gửi lại email kích hoạt tới ${email}. Vui lòng kiểm tra hộp thư.`);
    } catch {
      setError("Lỗi kết nối khi gửi lại email.");
    } finally {
      setResending(false);
    }
  }

  async function handleForgotPassword(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error?.message || "Không thể gửi link đặt lại mật khẩu.");
        return;
      }
      setNotice(
        "Nếu email tồn tại và đã kích hoạt, link đặt lại mật khẩu đã được gửi tới hộp thư của bạn.",
      );
    } catch {
      setError("Lỗi kết nối. Vui lòng thử lại.");
    } finally {
      setLoading(false);
    }
  }

  async function handleResetPassword(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const pwErr = validateClientPassword(password);
    if (pwErr) {
      setError(pwErr);
      return;
    }
    if (password !== confirmPassword) {
      setError("Mật khẩu xác nhận chưa khớp.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error?.message || "Không thể đổi mật khẩu. Vui lòng đăng nhập lại.");
        return;
      }
      await onSignedInRef.current();
    } catch {
      setError("Lỗi kết nối khi đổi mật khẩu.");
    } finally {
      setLoading(false);
    }
  }

  async function handleSaveDisplayName(e: React.FormEvent) {
    e.preventDefault();
    if (!displayName.trim()) {
      setError("Vui lòng nhập tên hiển thị của bạn.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName: displayName.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error?.message || "Không thể lưu tên hiển thị.");
        return;
      }
      await onSignedInRef.current(data.profile as Profile);
    } catch {
      setError("Lỗi kết nối khi lưu tên.");
    } finally {
      setLoading(false);
    }
  }

  return {
    mode,
    email,
    setEmail,
    password,
    setPassword,
    confirmPassword,
    setConfirmPassword,
    displayName,
    setDisplayName,
    showPassword,
    setShowPassword,
    loading,
    checkingSession,
    resending,
    needsVerificationHelp,
    notice,
    error,
    resetAll,
    switchTab,
    openForgot,
    checkSession,
    handleLogin,
    handleRegister,
    handleResendVerification,
    handleForgotPassword,
    handleResetPassword,
    handleSaveDisplayName,
  };
}


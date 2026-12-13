"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { identifyAnalyticsUser, trackEvent } from "@/lib/analytics/client";
import type { Profile } from "@/lib/domain/types";

export type AuthMode = "login" | "register" | "verify_notice" | "forgot" | "reset" | "name";

const BUILD_TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() || "";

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
  const [runtimeTurnstileSiteKey, setRuntimeTurnstileSiteKey] = useState("");
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileResetNonce, setTurnstileResetNonce] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(initialError);

  const turnstileSiteKey = runtimeTurnstileSiteKey || BUILD_TURNSTILE_SITE_KEY;

  const checkingRef = useRef(false);
  const pendingVerifyCredentialsRef = useRef<{ email: string; password: string } | null>(null);
  const turnstileTokenRef = useRef<string | null>(null);
  const turnstileInteractiveRef = useRef(false);
  const turnstileLoadFailedRef = useRef(false);
  const turnstileWaitersRef = useRef<Set<() => void>>(new Set());
  const onSignedInRef = useRef(onSignedIn);
  const getNextPathRef = useRef(getNextPath);

  const notifyTurnstileWaiters = useCallback(() => {
    for (const wake of turnstileWaitersRef.current) {
      wake();
    }
  }, []);

  const handleTurnstileTokenChange = useCallback(
    (token: string | null) => {
      turnstileTokenRef.current = token;
      setTurnstileToken(token);
      notifyTurnstileWaiters();
    },
    [notifyTurnstileWaiters],
  );

  const handleTurnstileInteractiveChange = useCallback(
    (interactive: boolean) => {
      turnstileInteractiveRef.current = interactive;
      notifyTurnstileWaiters();
    },
    [notifyTurnstileWaiters],
  );

  const handleTurnstileLoadFailedChange = useCallback(
    (failed: boolean) => {
      turnstileLoadFailedRef.current = failed;
      notifyTurnstileWaiters();
    },
    [notifyTurnstileWaiters],
  );

  const resetTurnstile = useCallback(() => {
    turnstileTokenRef.current = null;
    turnstileInteractiveRef.current = false;
    setTurnstileToken(null);
    setTurnstileResetNonce((prev) => prev + 1);
  }, []);

  const ensureTurnstileToken = useCallback(async (): Promise<
    { ok: true; token: string | null } | { ok: false; message: string }
  > => {
    if (!turnstileSiteKey) {
      return { ok: true, token: null };
    }
    if (turnstileTokenRef.current) {
      return { ok: true, token: turnstileTokenRef.current };
    }
    if (turnstileLoadFailedRef.current) {
      return {
        ok: false,
        message:
          "Không tải được xác minh bảo mật. Hãy thử tải lại trang hoặc tắt trình chặn quảng cáo cho thiennhan.cv.",
      };
    }
    if (turnstileInteractiveRef.current) {
      return {
        ok: false,
        message: "Vui lòng tick ô xác nhận bảo mật ở trên trước khi tiếp tục.",
      };
    }

    return new Promise((resolve) => {
      let settled = false;
      const cleanup = () => {
        turnstileWaitersRef.current.delete(onStateUpdate);
        clearTimeout(timer);
      };

      const finish = (
        result: { ok: true; token: string | null } | { ok: false; message: string },
      ) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(result);
      };

      const onStateUpdate = () => {
        if (turnstileTokenRef.current) {
          finish({ ok: true, token: turnstileTokenRef.current });
          return;
        }
        if (turnstileLoadFailedRef.current) {
          finish({
            ok: false,
            message:
              "Không tải được xác minh bảo mật. Hãy thử tải lại trang hoặc tắt trình chặn quảng cáo cho thiennhan.cv.",
          });
          return;
        }
        if (turnstileInteractiveRef.current) {
          finish({
            ok: false,
            message: "Vui lòng hoàn tất xác minh bảo mật vừa hiện ra rồi bấm lại nhé.",
          });
        }
      };

      const timer = setTimeout(() => {
        finish({
          ok: false,
          message: "Xác minh bảo mật đang phản hồi chậm. Vui lòng thử lại sau giây lát.",
        });
      }, 3000);

      turnstileWaitersRef.current.add(onStateUpdate);
      onStateUpdate();
    });
  }, [turnstileSiteKey]);

  const handleTurnstileFailure = useCallback(
    (
      data: { error?: { code?: string; message?: string; siteKey?: string } },
      fallbackMessage: string,
    ) => {
      if (data.error?.code === "CAPTCHA_REQUIRED" && data.error.siteKey) {
        setRuntimeTurnstileSiteKey(data.error.siteKey);
      }
      resetTurnstile();
      setError(data.error?.message || fallbackMessage);
    },
    [resetTurnstile],
  );

  useEffect(() => {
    onSignedInRef.current = onSignedIn;
    getNextPathRef.current = getNextPath;
  }, [onSignedIn, getNextPath]);

  const completeProfileSignIn = useCallback(
    async (profile: Profile | undefined, needsDisplayName?: boolean) => {
      pendingVerifyCredentialsRef.current = null;
      if (profile?.id) {
        identifyAnalyticsUser(profile.id, profile.authProvider);
      }
      if (needsDisplayName || !profile?.displayName?.trim()) {
        setMode("name");
        setError(null);
        return;
      }
      await onSignedInRef.current(profile);
    },
    [],
  );

  const requestPasswordSignIn = useCallback(
    async (credentials: { email: string; password: string }) => {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(credentials),
      });
      const data = (await res.json()) as {
        profile?: Profile;
        needsDisplayName?: boolean;
        error?: { code?: string; message?: string };
      };
      return { ok: res.ok, data };
    },
    [],
  );

  const resetAll = useCallback((nextInitialMode: AuthMode = "login", nextError: string | null = null) => {
    pendingVerifyCredentialsRef.current = null;
    resetTurnstile();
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
  }, [resetTurnstile]);

  const switchTab = useCallback((nextTab: "login" | "register") => {
    pendingVerifyCredentialsRef.current = null;
    resetTurnstile();
    setMode(nextTab);
    setPassword("");
    setConfirmPassword("");
    setError(null);
    setNotice(null);
    setNeedsVerificationHelp(false);
  }, [resetTurnstile]);

  const openForgot = useCallback(() => {
    pendingVerifyCredentialsRef.current = null;
    resetTurnstile();
    setMode("forgot");
    setError(null);
    setNotice(null);
  }, [resetTurnstile]);

  const checkSession = useCallback(async (manual: boolean) => {
    if (checkingRef.current) return;
    checkingRef.current = true;
    if (manual) {
      setCheckingSession(true);
      setError(null);
    }
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        const profile = data.profile as Profile | null;
        if (profile) {
          trackEvent("auth_email_verified", { via: "session_poll" });
          await completeProfileSignIn(profile);
          return;
        }
      }

      const pendingCreds = pendingVerifyCredentialsRef.current;
      if (manual && pendingCreds) {
        const { ok, data: loginData } = await requestPasswordSignIn(pendingCreds);
        if (ok) {
          trackEvent("auth_email_verified", { via: "cross_device_check" });
          await completeProfileSignIn(loginData.profile, loginData.needsDisplayName);
          return;
        }

        if (loginData.error?.code === "EMAIL_NOT_VERIFIED") {
          setError(
            "Tài khoản chưa được xác nhận email. Hãy mở hộp thư (kiểm tra thêm Spam/Quảng cáo) và bấm link kích hoạt trước nhé.",
          );
          return;
        }

        if (loginData.error?.code === "INVALID_CREDENTIALS") {
          pendingVerifyCredentialsRef.current = null;
          setError(
            "Email này đã đăng ký từ trước nhưng mật khẩu chưa khớp. Vui lòng chuyển sang Đăng nhập hoặc dùng Quên mật khẩu.",
          );
          return;
        }

        setError(
          loginData.error?.message ||
            "Không thể kiểm tra trạng thái xác nhận lúc này. Vui lòng thử lại.",
        );
        return;
      }

      if (manual) {
        setError(
          "Chưa thấy phiên kích hoạt ở trình duyệt này. Nếu bạn đã bấm link ở thiết bị khác, hãy chuyển sang tab Đăng nhập nhé.",
        );
      }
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
  }, [completeProfileSignIn, requestPasswordSignIn]);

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
      const { ok, data } = await requestPasswordSignIn({ email, password });
      if (!ok) {
        if (data.error?.code === "EMAIL_NOT_VERIFIED") {
          setNeedsVerificationHelp(true);
        }
        setError(data.error?.message || "Email hoặc mật khẩu chưa đúng.");
        return;
      }
      trackEvent("auth_login_succeeded", { method: "email" });
      await completeProfileSignIn(data.profile, data.needsDisplayName);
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
      const turnstileCheck = await ensureTurnstileToken();
      if (!turnstileCheck.ok) {
        setError(turnstileCheck.message);
        return;
      }

      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          password,
          displayName: displayName.trim(),
          next: getNextPathRef.current(),
          ...(turnstileCheck.token ? { turnstileToken: turnstileCheck.token } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        handleTurnstileFailure(data, "Không thể đăng ký tài khoản lúc này.");
        return;
      }
      pendingVerifyCredentialsRef.current = {
        email: email.trim().toLowerCase(),
        password,
      };
      trackEvent("auth_register_submitted", { method: "email" });
      resetTurnstile();
      setPassword("");
      setConfirmPassword("");
      setMode("verify_notice");
    } catch {
      resetTurnstile();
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
      const turnstileCheck = await ensureTurnstileToken();
      if (!turnstileCheck.ok) {
        setError(turnstileCheck.message);
        return;
      }

      const res = await fetch("/api/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          next: getNextPathRef.current(),
          ...(turnstileCheck.token ? { turnstileToken: turnstileCheck.token } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        handleTurnstileFailure(data, "Không thể gửi lại email kích hoạt.");
        return;
      }
      resetTurnstile();
      setNotice(`Đã gửi lại email kích hoạt tới ${email}. Vui lòng kiểm tra hộp thư.`);
    } catch {
      resetTurnstile();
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
      const turnstileCheck = await ensureTurnstileToken();
      if (!turnstileCheck.ok) {
        setError(turnstileCheck.message);
        return;
      }

      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          ...(turnstileCheck.token ? { turnstileToken: turnstileCheck.token } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        handleTurnstileFailure(data, "Không thể gửi link đặt lại mật khẩu.");
        return;
      }
      resetTurnstile();
      setNotice(
        "Nếu email tồn tại và đã kích hoạt, link đặt lại mật khẩu đã được gửi tới hộp thư của bạn.",
      );
    } catch {
      resetTurnstile();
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
      trackEvent("auth_password_reset_completed");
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
    turnstileSiteKey,
    turnstileResetNonce,
    turnstileToken,
    setTurnstileToken: handleTurnstileTokenChange,
    setTurnstileInteractive: handleTurnstileInteractiveChange,
    setTurnstileLoadFailed: handleTurnstileLoadFailedChange,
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


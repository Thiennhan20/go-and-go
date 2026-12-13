"use client";

import { CheckCircle2, Eye, EyeOff, Lock, Mail, RefreshCw, UserCheck } from "lucide-react";
import { GoogleAuthButton } from "./GoogleAuthButton";
import { TurnstileWidget } from "./TurnstileWidget";
import type { useAuthFlow } from "./useAuthFlow";

interface AuthFormFlowProps {
  idPrefix: string;
  flow: ReturnType<typeof useAuthFlow>;
  emailLabel?: string;
  compact?: boolean;
  googleNextPath?: string;
  onBeforeOAuth?: () => void;
}

export function AuthFormFlow({
  idPrefix,
  flow,
  emailLabel = "Địa chỉ email",
  compact = false,
  googleNextPath,
  onBeforeOAuth,
}: AuthFormFlowProps) {
  const {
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
    setTurnstileToken,
    notice,
    error,
    switchTab,
    openForgot,
    checkSession,
    handleLogin,
    handleRegister,
    handleResendVerification,
    handleForgotPassword,
    handleResetPassword,
    handleSaveDisplayName,
  } = flow;

  const spacingClass = compact ? "mt-4 space-y-3.5" : "mt-5 space-y-4";

  return (
    <>
      {(mode === "login" || mode === "register") && (
        <div
          role="tablist"
          aria-label="Chọn đăng nhập hoặc đăng ký"
          className="mt-4 grid grid-cols-2 rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === "login"}
            onClick={() => switchTab("login")}
            className={`${compact ? "min-h-9" : "min-h-10"} rounded-lg text-sm font-semibold transition-colors ${
              mode === "login"
                ? "bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs"
                : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
            }`}
          >
            Đăng nhập
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "register"}
            onClick={() => switchTab("register")}
            className={`${compact ? "min-h-9" : "min-h-10"} rounded-lg text-sm font-semibold transition-colors ${
              mode === "register"
                ? "bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs"
                : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
            }`}
          >
            Đăng ký
          </button>
        </div>
      )}

      {mode === "login" && (
        <form onSubmit={handleLogin} className={spacingClass}>
          <div>
            <label htmlFor={`${idPrefix}-login-email`} className="block text-sm font-semibold">
              {emailLabel}
            </label>
            <div className="relative mt-1.5">
              <Mail
                className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-[var(--ink-muted)]"
                aria-hidden="true"
              />
              <input
                id={`${idPrefix}-login-email`}
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="ten.ban@email.com"
                className="min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] pl-10 pr-3.5 text-base text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] sm:text-sm"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label htmlFor={`${idPrefix}-login-password`} className="block text-sm font-semibold">
                Mật khẩu
              </label>
              <button
                type="button"
                onClick={openForgot}
                className="text-xs font-semibold text-[var(--accent-brick)] hover:underline"
              >
                Quên mật khẩu?
              </button>
            </div>
            <div className="relative mt-1.5">
              <Lock
                className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-[var(--ink-muted)]"
                aria-hidden="true"
              />
              <input
                id={`${idPrefix}-login-password`}
                type={showPassword ? "text" : "password"}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Nhập mật khẩu"
                className="min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] pl-10 pr-11 text-base text-[var(--ink-primary)] sm:text-sm"
              />
              <button
                type="button"
                aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-2 top-1.5 flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)]"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {notice && (
            <div
              role="status"
              className="rounded-xl border border-[var(--status-finalized)]/25 bg-[var(--status-finalized-soft)] px-3.5 py-2.5 text-xs text-[var(--status-finalized)]"
            >
              {notice}
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="space-y-2 rounded-xl border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] px-3.5 py-2.5 text-sm text-[var(--status-danger)]"
            >
              <p>{error}</p>
              {needsVerificationHelp && (
                <div className="space-y-2.5 pt-1">
                  {turnstileSiteKey && (
                    <TurnstileWidget
                      siteKey={turnstileSiteKey}
                      action="resend"
                      resetNonce={turnstileResetNonce}
                      onTokenChange={setTurnstileToken}
                    />
                  )}
                  <button
                    type="button"
                    disabled={resending}
                    onClick={() => void handleResendVerification()}
                    className="inline-flex items-center gap-1.5 text-xs font-bold underline disabled:opacity-60"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${resending ? "animate-spin" : ""}`} />
                    <span>{resending ? "Đang gửi lại..." : "Gửi lại email kích hoạt"}</span>
                  </button>
                </div>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="min-h-11 w-full rounded-xl bg-[var(--accent-brick)] px-5 text-sm font-semibold text-white hover:bg-[var(--accent-brick-hover)] disabled:opacity-60"
          >
            {loading ? "Đang đăng nhập..." : "Đăng nhập"}
          </button>

          <GoogleAuthButton
            nextPath={googleNextPath}
            disabled={loading}
            onBeforeRedirect={onBeforeOAuth}
          />
        </form>
      )}

      {mode === "register" && (
        <form onSubmit={handleRegister} className={spacingClass}>
          <div>
            <label htmlFor={`${idPrefix}-reg-name`} className="block text-sm font-semibold">
              Tên hiển thị
            </label>
            <div className="relative mt-1.5">
              <UserCheck
                className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-[var(--ink-muted)]"
                aria-hidden="true"
              />
              <input
                id={`${idPrefix}-reg-name`}
                type="text"
                required
                maxLength={50}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Ví dụ: Ngọc Linh"
                className="min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] pl-10 pr-3.5 text-base text-[var(--ink-primary)] sm:text-sm"
              />
            </div>
          </div>

          <div>
            <label htmlFor={`${idPrefix}-reg-email`} className="block text-sm font-semibold">
              {emailLabel}
            </label>
            <div className="relative mt-1.5">
              <Mail
                className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-[var(--ink-muted)]"
                aria-hidden="true"
              />
              <input
                id={`${idPrefix}-reg-email`}
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="ten.ban@email.com"
                className="min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] pl-10 pr-3.5 text-base text-[var(--ink-primary)] sm:text-sm"
              />
            </div>
          </div>

          <div>
            <label htmlFor={`${idPrefix}-reg-password`} className="block text-sm font-semibold">
              Mật khẩu
            </label>
            <div className="relative mt-1.5">
              <Lock
                className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-[var(--ink-muted)]"
                aria-hidden="true"
              />
              <input
                id={`${idPrefix}-reg-password`}
                type={showPassword ? "text" : "password"}
                required
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Ít nhất 8 ký tự (gồm chữ và số)"
                className="min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] pl-10 pr-11 text-base text-[var(--ink-primary)] sm:text-sm"
              />
              <button
                type="button"
                aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-2 top-1.5 flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)]"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] px-3.5 py-2.5 text-sm text-[var(--status-danger)]"
            >
              {error}
            </div>
          )}

          {turnstileSiteKey && (
            <TurnstileWidget
              siteKey={turnstileSiteKey}
              action="register"
              resetNonce={turnstileResetNonce}
              onTokenChange={setTurnstileToken}
            />
          )}

          <button
            type="submit"
            disabled={loading}
            className="min-h-11 w-full rounded-xl bg-[var(--accent-brick)] px-5 text-sm font-semibold text-white hover:bg-[var(--accent-brick-hover)] disabled:opacity-60"
          >
            {loading ? "Đang tạo tài khoản..." : "Đăng ký & gửi email kích hoạt"}
          </button>

          <GoogleAuthButton
            nextPath={googleNextPath}
            disabled={loading}
            onBeforeRedirect={onBeforeOAuth}
          />
        </form>
      )}

      {mode === "verify_notice" && (
        <div className={`${compact ? "mt-4" : "mt-5"} space-y-4`}>
          <div
            className={`rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] ${compact ? "p-3.5" : "p-4"} text-sm text-[var(--ink-secondary)]`}
          >
            <div className="flex items-start gap-2.5">
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-finalized)]"
                aria-hidden="true"
              />
              <div className="space-y-1">
                <p className="font-semibold text-[var(--ink-primary)]">
                  Mở hộp thư và bấm link xác nhận tài khoản
                </p>
                <p className="text-xs leading-relaxed">
                  Tài khoản chỉ được kích hoạt sau khi bạn bấm xác nhận trong email. Khi quay lại tab
                  này sẽ tự đăng nhập — nếu bạn mở link ở trình duyệt hoặc thiết bị khác, hãy bấm
                  &ldquo;Tôi đã xác nhận email&rdquo; bên dưới.
                </p>
              </div>
            </div>
          </div>

          {notice && (
            <div
              role="status"
              className="rounded-xl border border-[var(--status-finalized)]/25 bg-[var(--status-finalized-soft)] px-3.5 py-2.5 text-xs text-[var(--status-finalized)]"
            >
              {notice}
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

          <div className="flex flex-col gap-2">
            <button
              type="button"
              disabled={checkingSession}
              onClick={() => void checkSession(true)}
              className="min-h-11 w-full rounded-xl bg-[var(--accent-brick)] px-5 text-sm font-semibold text-white hover:bg-[var(--accent-brick-hover)] disabled:opacity-60"
            >
              {checkingSession ? "Đang kiểm tra..." : "Tôi đã xác nhận email"}
            </button>
            {turnstileSiteKey && (
              <div className="pt-1">
                <TurnstileWidget
                  siteKey={turnstileSiteKey}
                  action="resend"
                  resetNonce={turnstileResetNonce}
                  onTokenChange={setTurnstileToken}
                />
              </div>
            )}
            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                disabled={resending}
                onClick={() => void handleResendVerification()}
                className="text-xs font-semibold text-[var(--ink-secondary)] hover:underline disabled:opacity-60"
              >
                {resending ? "Đang gửi lại..." : "Gửi lại email kích hoạt"}
              </button>
              <button
                type="button"
                onClick={() => switchTab("login")}
                className="text-xs font-semibold text-[var(--accent-brick)] hover:underline"
              >
                Chuyển sang Đăng nhập
              </button>
            </div>
          </div>
        </div>
      )}

      {mode === "forgot" && (
        <form onSubmit={handleForgotPassword} className={spacingClass}>
          <div>
            <label htmlFor={`${idPrefix}-forgot-email`} className="block text-sm font-semibold">
              Email đã đăng ký
            </label>
            <div className="relative mt-1.5">
              <Mail
                className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-[var(--ink-muted)]"
                aria-hidden="true"
              />
              <input
                id={`${idPrefix}-forgot-email`}
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="ten.ban@email.com"
                className="min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] pl-10 pr-3.5 text-base text-[var(--ink-primary)] sm:text-sm"
              />
            </div>
          </div>

          {notice && (
            <div
              role="status"
              className="rounded-xl border border-[var(--status-finalized)]/25 bg-[var(--status-finalized-soft)] px-3.5 py-2.5 text-xs text-[var(--status-finalized)]"
            >
              {notice}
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

          {turnstileSiteKey && (
            <TurnstileWidget
              siteKey={turnstileSiteKey}
              action="forgot"
              resetNonce={turnstileResetNonce}
              onTokenChange={setTurnstileToken}
            />
          )}

          <div className="flex flex-col gap-2">
            <button
              type="submit"
              disabled={loading}
              className="min-h-11 w-full rounded-xl bg-[var(--accent-brick)] px-5 text-sm font-semibold text-white hover:bg-[var(--accent-brick-hover)] disabled:opacity-60"
            >
              {loading ? "Đang gửi..." : "Gửi link đặt lại mật khẩu"}
            </button>
            <button
              type="button"
              onClick={() => switchTab("login")}
              className={`${compact ? "min-h-9" : "min-h-10"} text-xs font-semibold text-[var(--ink-secondary)] hover:underline`}
            >
              Quay lại Đăng nhập
            </button>
          </div>
        </form>
      )}

      {mode === "reset" && (
        <form onSubmit={handleResetPassword} className="mt-5 space-y-4">
          <div>
            <label htmlFor={`${idPrefix}-reset-password`} className="block text-sm font-semibold">
              Mật khẩu mới
            </label>
            <div className="relative mt-1.5">
              <Lock
                className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-[var(--ink-muted)]"
                aria-hidden="true"
              />
              <input
                id={`${idPrefix}-reset-password`}
                type={showPassword ? "text" : "password"}
                required
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Ít nhất 8 ký tự (gồm chữ và số)"
                className="min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] pl-10 pr-11 text-base text-[var(--ink-primary)] sm:text-sm"
              />
              <button
                type="button"
                aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-2 top-1.5 flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)]"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div>
            <label htmlFor={`${idPrefix}-reset-confirm`} className="block text-sm font-semibold">
              Nhập lại mật khẩu mới
            </label>
            <div className="relative mt-1.5">
              <Lock
                className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-[var(--ink-muted)]"
                aria-hidden="true"
              />
              <input
                id={`${idPrefix}-reset-confirm`}
                type={showPassword ? "text" : "password"}
                required
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Nhập lại mật khẩu ở trên"
                className="min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] pl-10 pr-3.5 text-base text-[var(--ink-primary)] sm:text-sm"
              />
            </div>
          </div>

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
            disabled={loading}
            className="min-h-11 w-full rounded-xl bg-[var(--accent-brick)] px-5 text-sm font-semibold text-white hover:bg-[var(--accent-brick-hover)] disabled:opacity-60"
          >
            {loading ? "Đang cập nhật..." : "Lưu mật khẩu mới"}
          </button>
        </form>
      )}

      {mode === "name" && (
        <form onSubmit={handleSaveDisplayName} className="mt-4 space-y-4">
          <div>
            <label htmlFor={`${idPrefix}-display-name`} className="block text-sm font-semibold">
              Tên hiển thị của bạn
            </label>
            <div className="relative mt-1.5">
              <UserCheck
                className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-[var(--ink-muted)]"
                aria-hidden="true"
              />
              <input
                id={`${idPrefix}-display-name`}
                type="text"
                required
                maxLength={50}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Ví dụ: Ngọc Linh"
                className="min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] pl-10 pr-3.5 text-base text-[var(--ink-primary)] sm:text-sm"
              />
            </div>
          </div>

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
            disabled={loading}
            className="min-h-11 w-full rounded-xl bg-[var(--accent-brick)] px-5 text-sm font-semibold text-white hover:bg-[var(--accent-brick-hover)] disabled:opacity-60"
          >
            {loading ? "Đang lưu..." : "Hoàn tất"}
          </button>
        </form>
      )}
    </>
  );
}


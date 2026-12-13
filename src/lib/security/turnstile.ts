import { getTurnstileConfig } from "../env";
import { getClientIp, noStoreJson } from "./http";

const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const VERIFY_TIMEOUT_MS = 4000;

export interface TurnstileCheckOptions {
  request: Request;
  token?: string | null;
  expectedAction?: string;
}

/**
 * Kiểm tra token Cloudflare Turnstile cho các endpoint gửi email xác thực.
 * Nếu chưa cấu hình đủ biến môi trường Turnstile, tự động cho qua êm để không chặn môi trường test.
 */
export async function enforceTurnstileIfConfigured({
  request,
  token,
  expectedAction,
}: TurnstileCheckOptions): Promise<Response | null> {
  const config = getTurnstileConfig();
  if (!config) {
    return null;
  }

  const trimmedToken = token?.trim();
  if (!trimmedToken) {
    return noStoreJson(
      {
        error: {
          code: "CAPTCHA_REQUIRED",
          siteKey: config.siteKey,
          message: "Vui lòng hoàn tất xác minh bảo mật trước khi tiếp tục.",
        },
      },
      { status: 400 },
    );
  }

  try {
    const clientIp = getClientIp(request);
    const verifyRes = await fetch(TURNSTILE_VERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        secret: config.secretKey,
        response: trimmedToken,
        ...(clientIp !== "unknown" ? { remoteip: clientIp } : {}),
        idempotency_key: globalThis.crypto.randomUUID(),
      }),
      signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
      cache: "no-store",
    });

    if (!verifyRes.ok) {
      return noStoreJson(
        {
          error: {
            code: "CAPTCHA_FAILED",
            message: "Không thể xác minh bảo mật lúc này. Vui lòng thử lại.",
          },
        },
        { status: 502 },
      );
    }

    const payload = (await verifyRes.json()) as {
      success?: boolean;
      action?: string;
    };

    const actionMatches =
      !expectedAction || !payload.action || payload.action === expectedAction;

    if (!payload.success || !actionMatches) {
      return noStoreJson(
        {
          error: {
            code: "CAPTCHA_FAILED",
            message: "Xác minh bảo mật chưa hợp lệ hoặc đã hết hạn. Vui lòng thử lại.",
          },
        },
        { status: 400 },
      );
    }

    return null;
  } catch {
    return noStoreJson(
      {
        error: {
          code: "CAPTCHA_FAILED",
          message: "Kết nối xác minh bảo mật bị gián đoạn. Vui lòng thử lại.",
        },
      },
      { status: 503 },
    );
  }
}


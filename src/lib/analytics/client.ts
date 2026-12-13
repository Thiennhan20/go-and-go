import type { PostHog } from "posthog-js";

export type AnalyticsEventName =
  | "auth_login_succeeded"
  | "auth_register_submitted"
  | "auth_google_clicked"
  | "auth_email_verified"
  | "auth_password_reset_completed"
  | "room_created"
  | "room_joined"
  | "poll_opened"
  | "place_nominated"
  | "vote_toggled"
  | "poll_finalized"
  | "photo_uploaded"
  | "photo_liked"
  | "comment_posted";

type PrimitivePropValue = string | number | boolean | null;
export type AnalyticsProperties = Record<string, PrimitivePropValue>;

const BUILD_POSTHOG_KEY = process.env.NEXT_PUBLIC_POSTHOG_KEY?.trim() || "";
const BUILD_POSTHOG_HOST =
  process.env.NEXT_PUBLIC_POSTHOG_HOST?.trim() || "https://us.i.posthog.com";

const SENSITIVE_QUERY_KEYS = new Set([
  "token_hash",
  "token",
  "code",
  "next",
  "error_description",
  "access_token",
  "refresh_token",
]);

let posthogClient: PostHog | null = null;
let initPromise: Promise<PostHog | null> | null = null;
let configuredEnabled = Boolean(BUILD_POSTHOG_KEY);
const pendingQueue: Array<(client: PostHog) => void> = [];

/**
 * Ẩn token mời phòng và các query nhạy cảm trước khi ghi nhận đường dẫn trang vào PostHog.
 */
export function sanitizeAnalyticsLocation(pathname: string, search = ""): string {
  const safePath = pathname.startsWith("/invite/") ? "/invite/[token]" : pathname || "/";
  if (!search) return safePath;

  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const cleanParams = new URLSearchParams();
  for (const [key, value] of params.entries()) {
    if (!SENSITIVE_QUERY_KEYS.has(key.toLowerCase())) {
      cleanParams.set(key, value);
    }
  }
  const queryString = cleanParams.toString();
  return queryString ? `${safePath}?${queryString}` : safePath;
}

function enqueueOrRun(action: (client: PostHog) => void): void {
  if (typeof window === "undefined" || !configuredEnabled) return;
  if (posthogClient) {
    action(posthogClient);
    return;
  }
  if (pendingQueue.length < 40) {
    pendingQueue.push(action);
  }
}

export function initAnalytics(runtimeKey?: string, runtimeHost?: string): Promise<PostHog | null> {
  if (typeof window === "undefined") return Promise.resolve(null);

  const resolvedKey = runtimeKey?.trim() || BUILD_POSTHOG_KEY;
  if (!resolvedKey) {
    configuredEnabled = false;
    pendingQueue.length = 0;
    return Promise.resolve(null);
  }

  configuredEnabled = true;
  if (posthogClient) return Promise.resolve(posthogClient);
  if (initPromise) return initPromise;

  const resolvedHost = (runtimeHost?.trim() || BUILD_POSTHOG_HOST).replace(/\/+$/, "");

  initPromise = import("posthog-js/no-external")
    .then((mod) => {
      const client = mod.default;
      client.init(resolvedKey, {
        api_host: resolvedHost,
        person_profiles: "identified_only",
        capture_pageview: false,
        capture_pageleave: true,
        autocapture: false,
        disable_session_recording: true,
        disable_surveys: true,
        persistence: "localStorage+cookie",
      });
      posthogClient = client;
      while (pendingQueue.length > 0) {
        const nextAction = pendingQueue.shift();
        nextAction?.(client);
      }
      return client;
    })
    .catch(() => {
      initPromise = null;
      return null;
    });

  return initPromise;
}

export function trackPageview(pathname: string, search = ""): void {
  enqueueOrRun((client) => {
    const safeLocation = sanitizeAnalyticsLocation(pathname, search);
    const origin = window.location.origin;
    client.capture("$pageview", {
      $current_url: `${origin}${safeLocation}`,
      pathname: safeLocation.split("?")[0],
    });
  });
}

export function trackEvent(event: AnalyticsEventName, properties?: AnalyticsProperties): void {
  enqueueOrRun((client) => {
    client.capture(event, properties);
  });
}

export function identifyAnalyticsUser(userId: string, authProvider?: string): void {
  if (!userId) return;
  enqueueOrRun((client) => {
    client.identify(
      userId,
      authProvider ? { auth_provider: authProvider } : undefined,
    );
  });
}

export function resetAnalyticsUser(): void {
  enqueueOrRun((client) => {
    client.reset();
  });
}


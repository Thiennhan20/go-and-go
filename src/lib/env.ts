import { parseAdminUserIds } from "./security/admin-allowlist";

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim(),
  );
}

export interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
}

export function getR2Config(): R2Config | null {
  const accountId = process.env.R2_ACCOUNT_ID?.trim();
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
  const bucketName = process.env.R2_BUCKET_NAME?.trim();

  if (!accountId || !accessKeyId || !secretAccessKey || !bucketName) {
    return null;
  }

  return { accountId, accessKeyId, secretAccessKey, bucketName };
}

export function isR2Configured(): boolean {
  return getR2Config() !== null;
}

export function getSiteUrl(): string {
  return process.env.NEXT_PUBLIC_SITE_URL?.trim() || "http://localhost:3000";
}

export function getSupabaseServiceRoleKey(): string {
  return process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || "";
}

export function getAdminUserIds(): Set<string> {
  return parseAdminUserIds(process.env.ADMIN_USER_IDS);
}

export type GeminiApiProvider = "aistudio" | "vertex";

export interface GeminiConfig {
  apiKey: string;
  provider: GeminiApiProvider;
  textModel: string;
  imageModel: string;
}

export function getGeminiConfig(): GeminiConfig | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim() || "";
  if (!apiKey) return null;

  const providerRaw = process.env.GEMINI_API_PROVIDER?.trim().toLowerCase();
  const provider: GeminiApiProvider = providerRaw === "vertex" ? "vertex" : "aistudio";

  const textModel =
    process.env.GEMINI_TEXT_MODEL?.trim() ||
    (provider === "vertex" ? "gemini-3.8-flash" : "gemini-3.5-flash-lite");
  const imageModel =
    process.env.GEMINI_IMAGE_MODEL?.trim() || "gemini-nano-banana-3";

  return { apiKey, provider, textModel, imageModel };
}

export function isGeminiConfigured(): boolean {
  return getGeminiConfig() !== null;
}

export function getCronSecret(): string {
  return process.env.CRON_SECRET?.trim() || "";
}

export type SeasonalImageProvider = "auto" | "cloudflare" | "gemini" | "none";

export function getSeasonalImageProvider(): SeasonalImageProvider {
  const raw = process.env.SEASONAL_IMAGE_PROVIDER?.trim().toLowerCase();
  if (raw === "cloudflare" || raw === "gemini" || raw === "none") {
    return raw;
  }
  return "auto";
}

export interface CloudflareAiConfig {
  accountId: string;
  apiToken: string;
  imageModel: string;
}

export function getCloudflareAiConfig(): CloudflareAiConfig | null {
  const accountId =
    process.env.CLOUDFLARE_ACCOUNT_ID?.trim() || process.env.R2_ACCOUNT_ID?.trim() || "";
  const apiToken =
    process.env.CLOUDFLARE_AI_TOKEN?.trim() || process.env.CLOUDFLARE_API_TOKEN?.trim() || "";
  const imageModel =
    process.env.CLOUDFLARE_AI_IMAGE_MODEL?.trim() || "@cf/black-forest-labs/flux-1-schnell";

  if (!accountId || !apiToken) {
    return null;
  }
  return { accountId, apiToken, imageModel };
}

export function getCloudflareAiImageModel(): string {
  return process.env.CLOUDFLARE_AI_IMAGE_MODEL?.trim() || "@cf/black-forest-labs/flux-1-schnell";
}

export interface GoogleOAuthConfig {
  clientId: string;
  clientSecret: string;
}

export function getGoogleOAuthConfig(): GoogleOAuthConfig | null {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    return null;
  }
  return { clientId, clientSecret };
}

export function isSeparateGoogleOAuthConfigured(): boolean {
  return Boolean(
    isSupabaseConfigured() && getSupabaseServiceRoleKey() && getGoogleOAuthConfig(),
  );
}

export interface TurnstileConfig {
  siteKey: string;
  secretKey: string;
}

export function getTurnstileSiteKey(): string {
  return (
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() ||
    process.env.TURNSTILE_SITE_KEY?.trim() ||
    ""
  );
}

export function getTurnstileConfig(): TurnstileConfig | null {
  const siteKey = getTurnstileSiteKey();
  const secretKey = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!siteKey || !secretKey) {
    return null;
  }
  return { siteKey, secretKey };
}

export function isTurnstileConfigured(): boolean {
  return getTurnstileConfig() !== null;
}

export interface UpstashRedisConfig {
  url: string;
  token: string;
}

export function getUpstashRedisConfig(): UpstashRedisConfig | null {
  const url =
    process.env.UPSTASH_REDIS_REST_URL?.trim() || process.env.KV_REST_API_URL?.trim() || "";
  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN?.trim() || process.env.KV_REST_API_TOKEN?.trim() || "";

  if (!url || !token) {
    return null;
  }

  return { url, token };
}

export function isUpstashRedisConfigured(): boolean {
  return getUpstashRedisConfig() !== null;
}

export interface PostHogPublicConfig {
  key: string;
  host: string;
}

export function getPostHogPublicConfig(): PostHogPublicConfig | null {
  const key =
    process.env.NEXT_PUBLIC_POSTHOG_KEY?.trim() || process.env.POSTHOG_KEY?.trim() || "";
  if (!key) {
    return null;
  }
  const host =
    process.env.NEXT_PUBLIC_POSTHOG_HOST?.trim() ||
    process.env.POSTHOG_HOST?.trim() ||
    "https://us.i.posthog.com";
  return {
    key,
    host: host.replace(/\/+$/, ""),
  };
}

export function isPostHogConfigured(): boolean {
  return getPostHogPublicConfig() !== null;
}

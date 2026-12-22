import { getCloudflareContext } from "@opennextjs/cloudflare";
import { type DetectedImageMime, sanitizeAndCompressImage } from "@/lib/domain/image-sanitizer";
import { getCloudflareAiConfig, getCloudflareAiImageModel } from "@/lib/env";

const CF_AI_TIMEOUT_MS = 45_000;

interface WorkersAiBinding {
  run(model: string, input: Record<string, unknown>): Promise<unknown>;
}

export interface CloudflareAiBannerResult {
  buffer: Buffer | null;
  mimeType: DetectedImageMime | null;
  modelUsed: string | null;
  warning: string | null;
}

async function resolveWorkersAiBinding(): Promise<WorkersAiBinding | null> {
  try {
    const ctx = await getCloudflareContext({ async: true });
    const ai = (ctx?.env as unknown as { AI?: WorkersAiBinding } | undefined)?.AI;
    if (ai && typeof ai.run === "function") {
      return ai;
    }
    return null;
  } catch {
    return null;
  }
}

export async function isCloudflareAiAvailable(): Promise<boolean> {
  if (getCloudflareAiConfig()) return true;
  const binding = await resolveWorkersAiBinding();
  return binding !== null;
}

function buildFluxPrompt(bannerPrompt: string): string {
  const base = bannerPrompt.trim().slice(0, 1800);
  return `${base}, wide panoramic banner composition, festive warm editorial illustration, high quality, soft lighting, clean minimal background, no text, no letters, no watermark, no logos`;
}

function extractBase64Image(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const obj = payload as Record<string, unknown>;
  if (typeof obj.image === "string" && obj.image.trim()) {
    return obj.image.trim();
  }
  const result = obj.result;
  if (result && typeof result === "object") {
    const r = result as Record<string, unknown>;
    if (typeof r.image === "string" && r.image.trim()) {
      return r.image.trim();
    }
  }
  return null;
}

async function toSanitizedBuffer(raw: Buffer): Promise<{
  buffer: Buffer;
  mimeType: DetectedImageMime;
}> {
  const sanitized = await sanitizeAndCompressImage(raw);
  return { buffer: sanitized.buffer, mimeType: sanitized.mimeType };
}

/**
 * Sinh ảnh banner miễn phí bằng Cloudflare Workers AI (@cf/black-forest-labs/flux-1-schnell).
 * - Production trên Cloudflare Workers: ưu tiên binding `env.AI` (0 cần token).
 * - Local dev (`npm run dev`): fallback sang REST API nếu có `CLOUDFLARE_AI_TOKEN`.
 * Chú ý: flux-1-schnell chỉ nhận `prompt` và `steps` (KHÔNG truyền width/height để tránh 400).
 */
export async function generateSeasonalBannerWithCloudflareAi(
  bannerPrompt: string,
): Promise<CloudflareAiBannerResult> {
  const model = getCloudflareAiImageModel();
  const prompt = buildFluxPrompt(bannerPrompt);

  // Ưu tiên 1: Cloudflare Workers AI binding (production)
  const binding = await resolveWorkersAiBinding();
  if (binding) {
    try {
      const output = await binding.run(model, { prompt, steps: 4 });
      if (output instanceof Uint8Array || output instanceof ArrayBuffer) {
        const raw = Buffer.from(
          output instanceof ArrayBuffer ? new Uint8Array(output) : output,
        );
        const { buffer, mimeType } = await toSanitizedBuffer(raw);
        return { buffer, mimeType, modelUsed: model, warning: null };
      }

      const b64 = extractBase64Image(output);
      if (b64) {
        const raw = Buffer.from(b64, "base64");
        const { buffer, mimeType } = await toSanitizedBuffer(raw);
        return { buffer, mimeType, modelUsed: model, warning: null };
      }
      return {
        buffer: null,
        mimeType: null,
        modelUsed: null,
        warning: "Cloudflare Workers AI không trả về dữ liệu ảnh hợp lệ.",
      };
    } catch (err) {
      // Nếu binding lỗi (ví dụ local remote proxy chưa bật), thử fallback sang REST token nếu có
      const cfg = getCloudflareAiConfig();
      if (!cfg) {
        return {
          buffer: null,
          mimeType: null,
          modelUsed: null,
          warning: `Lỗi Cloudflare Workers AI: ${(err instanceof Error ? err.message : String(err)).slice(0, 140)}`,
        };
      }
    }
  }

  // Ưu tiên 2: Cloudflare Workers AI REST API (dùng CLOUDFLARE_AI_TOKEN ở máy local)
  const cfg = getCloudflareAiConfig();
  if (!cfg) {
    return {
      buffer: null,
      mimeType: null,
      modelUsed: null,
      warning:
        "Chưa cấu hình CLOUDFLARE_AI_TOKEN ở máy local (khi deploy lên Cloudflare Workers sẽ tự dùng binding AI miễn phí).",
    };
  }

  try {
    const endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(cfg.accountId)}/ai/run/${cfg.imageModel}`;
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.apiToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ prompt, steps: 4 }),
      signal: AbortSignal.timeout(CF_AI_TIMEOUT_MS),
      cache: "no-store",
    });

    if (!res.ok) {
      const errBody = (await res.json().catch(() => ({}))) as {
        errors?: Array<{ message?: string }>;
      };
      const detail = errBody.errors?.[0]?.message || `HTTP ${res.status}`;
      return {
        buffer: null,
        mimeType: null,
        modelUsed: null,
        warning: `Cloudflare AI trả về lỗi (${detail.slice(0, 140)}).`,
      };
    }

    const contentType = res.headers.get("content-type") || "";
    if (contentType.startsWith("image/")) {
      const raw = Buffer.from(await res.arrayBuffer());
      const { buffer, mimeType } = await toSanitizedBuffer(raw);
      return { buffer, mimeType, modelUsed: cfg.imageModel, warning: null };
    }

    const data = await res.json().catch(() => null);
    const b64 = extractBase64Image(data);
    if (!b64) {
      return {
        buffer: null,
        mimeType: null,
        modelUsed: null,
        warning: "Phản hồi Cloudflare AI không chứa dữ liệu ảnh.",
      };
    }

    const raw = Buffer.from(b64, "base64");
    const { buffer, mimeType } = await toSanitizedBuffer(raw);
    return { buffer, mimeType, modelUsed: cfg.imageModel, warning: null };
  } catch (err) {
    return {
      buffer: null,
      mimeType: null,
      modelUsed: null,
      warning: `Lỗi kết nối Cloudflare AI: ${(err instanceof Error ? err.message : String(err)).slice(0, 120)}`,
    };
  }
}


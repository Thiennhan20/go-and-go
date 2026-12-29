import { generateSeasonalBannerWithCloudflareAi, isCloudflareAiAvailable } from "@/lib/ai/cloudflare-ai";
import { AppError } from "@/lib/data/repository";
import { type DetectedImageMime, sanitizeAndCompressImage } from "@/lib/domain/image-sanitizer";
import { type GeminiConfig, getGeminiConfig, getSeasonalImageProvider } from "@/lib/env";
import {
  sanitizeSeasonalConfig,
  type SeasonalEffectConfig,
} from "@/lib/seasonal/schema";

const GEMINI_TEXT_TIMEOUT_MS = 28_000;
const GEMINI_IMAGE_TIMEOUT_MS = 45_000;

export interface SeasonalChatHistoryTurn {
  role: "user" | "assistant";
  content: string;
}

export interface GeneratedSeasonalDesign {
  config: SeasonalEffectConfig;
  summary: string;
  bannerPrompt: string;
  modelUsed: string;
  promptUsed: string;
}

export interface GeneratedSeasonalBanner {
  buffer: Buffer | null;
  mimeType: DetectedImageMime | null;
  modelUsed: string | null;
  warning: string | null;
}

function buildGeminiEndpoint(cfg: GeminiConfig, model: string): { url: string; headers: HeadersInit } {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };

  if (cfg.provider === "vertex") {
    const url = `https://aiplatform.googleapis.com/v1/publishers/google/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`;
    return { url, headers };
  }

  // Google AI Studio: truyền API key qua header (tránh lộ key trên URL log)
  headers["x-goog-api-key"] = cfg.apiKey;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  return { url, headers };
}

function extractJsonObject(rawText: string): Record<string, unknown> {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    const parsed = JSON.parse(candidate);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    const firstBrace = candidate.indexOf("{");
    const lastBrace = candidate.lastIndexOf("}");
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      const sliced = JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
      if (sliced && typeof sliced === "object" && !Array.isArray(sliced)) {
        return sliced as Record<string, unknown>;
      }
    }
  }
  throw new Error("Phản hồi Gemini không đúng định dạng JSON.");
}

function buildSystemInstruction(): string {
  return [
    "Bạn là giám đốc mỹ thuật giao diện cho ứng dụng web tiếng Việt 'Đi Đâu Đây' (mở phòng 24h chia sẻ ảnh khoảnh khắc thường ngày và trò chuyện cùng bạn bè).",
    "Nhiệm vụ: Thiết kế cấu hình hiệu ứng mùa lễ tinh tế, sang trọng, chạy mượt 60fps trên CẢ giao diện Sáng (#FAF6EE) và Tối (#171311).",
    "Yêu cầu bắt buộc:",
    "- CHỈ trả về đúng 1 JSON object hợp lệ (không thêm markdown, không giải thích ngoài JSON).",
    "- KHÔNG sinh JavaScript, HTML hay đường dẫn URL ngoài.",
    "- Đảm bảo câu chữ tiếng Việt tự nhiên, ngắn gọn, ấm áp, đúng dịp lễ.",
    "- Màu `colorLight` phải đủ tương phản trên nền kem sáng; màu `colorDark` phải sáng dịu trên nền tối.",
    "- Cấu trúc JSON chính xác:",
    JSON.stringify({
      summary: "Tóm tắt ngắn tiếng Việt (1 câu) về thay đổi / ý tưởng hiệu ứng",
      bannerPrompt:
        "Prompt tiếng Anh ngắn để vẽ ảnh banner 16:9 nghệ thuật, ấm cúng, KHÔNG CHỮ (no text, no watermark, no logos) hợp chủ đề dịp lễ cho ứng dụng chia sẻ ảnh khoảnh khắc cùng bạn bè",
      config: {
        badge: "Nhãn ngắn 2-4 từ (vd: Chào Xuân 2027)",
        title: "Tiêu đề banner ngắn tối đa 70 ký tự",
        subtitle: "Phụ đề 1 câu ấm áp tối đa 130 ký tự",
        motion: "fall | float_up | sparkle | confetti",
        densityDesktop: 22,
        densityMobile: 9,
        speedSecondsMin: 12,
        speedSecondsMax: 22,
        driftPx: 22,
        opacityLight: 0.82,
        opacityDark: 0.72,
        garlandColors: ["#C4492D", "#C89B3C", "#1E5B3A"],
        accentLight: "#C4492D",
        accentDark: "#E06244",
        particles: [
          {
            shape:
              "dot | snowflake | blossom | petal | heart | lantern | star | leaf | spark | ribbon | bat | pumpkin | custom_svg",
            weight: 3,
            minSize: 5,
            maxSize: 12,
            colorLight: "#C4492D",
            colorDark: "#F5C26B",
            customSvg: [
              {
                tag: "path | circle | ellipse | polygon | rect",
                d: "tuỳ chọn nếu tag=path (viewBox 0 0 24 24)",
                fill: "#RRGGBB",
              },
            ],
          },
        ],
      },
    }),
    "- Lưu ý: mật độ `densityDesktop` từ 10 đến 30, `densityMobile` từ 5 đến 11, tối đa 3 loại `particles`.",
    "- Có thể dùng 1 particle `custom_svg` đơn giản (tối đa 4 hình học, viewBox 0 0 24 24) nếu dịp lễ có biểu tượng riêng rất đặc trưng.",
  ].join("\n");
}

function formatEventContext(params: {
  eventName: string;
  occasionHint: string;
  startsAt: string;
  endsAt: string;
}): string {
  return [
    `Dịp lễ: ${params.eventName}`,
    params.occasionHint ? `Gợi ý đặc trưng: ${params.occasionHint}` : "",
    `Thời gian áp dụng: ${params.startsAt} → ${params.endsAt}`,
  ]
    .filter(Boolean)
    .join("\n");
}

async function requestGeminiText(
  cfg: GeminiConfig,
  model: string,
  payload: Record<string, unknown>,
): Promise<{ ok: true; text: string } | { ok: false; status: number; message: string }> {
  const { url, headers } = buildGeminiEndpoint(cfg, model);
  const res = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(GEMINI_TEXT_TIMEOUT_MS),
    cache: "no-store",
  });

  const data = (await res.json().catch(() => ({}))) as {
    error?: { message?: string };
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };

  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      message: data.error?.message || `Gemini API trả về HTTP ${res.status}`,
    };
  }

  const text = (data.candidates?.[0]?.content?.parts ?? [])
    .map((p) => p.text ?? "")
    .join("")
    .trim();

  if (!text) {
    return {
      ok: false,
      status: 502,
      message: "Gemini không trả về nội dung văn bản.",
    };
  }

  return { ok: true, text };
}

export async function generateSeasonalDesignWithGemini(params: {
  mode: "initial" | "refine";
  eventName: string;
  occasionHint: string;
  startsAt: string;
  endsAt: string;
  currentConfig?: SeasonalEffectConfig | null;
  chatHistory?: SeasonalChatHistoryTurn[];
  userInstruction?: string;
}): Promise<GeneratedSeasonalDesign> {
  const cfg = getGeminiConfig();
  if (!cfg) {
    throw new AppError(
      "GEMINI_NOT_CONFIGURED",
      "Chưa cấu hình GEMINI_API_KEY trên máy chủ.",
      503,
    );
  }

  const eventContext = formatEventContext(params);
  let promptUsed = "";

  if (params.mode === "refine" && params.currentConfig) {
    const historySnippet = (params.chatHistory ?? [])
      .slice(-8)
      .map((turn) => `${turn.role === "user" ? "Admin" : "AI"}: ${turn.content.slice(0, 400)}`)
      .join("\n");

    promptUsed = [
      eventContext,
      "",
      "Cấu hình JSON HIỆN TẠI:",
      JSON.stringify(params.currentConfig),
      historySnippet ? `\nLịch sử trao đổi gần đây:\n${historySnippet}` : "",
      "",
      `Yêu cầu chỉnh sửa mới của Admin: ${params.userInstruction?.trim() || "Tinh chỉnh đẹp và hài hòa hơn."}`,
      "",
      "Hãy trả về JSON đầy đủ sau khi chỉnh sửa theo đúng yêu cầu (giữ nguyên các phần đẹp không bị yêu cầu đổi).",
    ]
      .filter((line) => line !== undefined)
      .join("\n");
  } else {
    promptUsed = [
      eventContext,
      params.userInstruction?.trim()
        ? `Yêu cầu bổ sung từ Admin: ${params.userInstruction.trim()}`
        : "Hãy tự lên ý tưởng và thiết kế hiệu ứng mùa lễ thật đẹp, thanh lịch, dễ chịu cho cả nền Sáng và Tối.",
    ].join("\n\n");
  }

  const payload: Record<string, unknown> = {
    systemInstruction: {
      parts: [{ text: buildSystemInstruction() }],
    },
    contents: [
      {
        role: "user",
        parts: [{ text: promptUsed }],
      },
    ],
    generationConfig: {
      temperature: params.mode === "refine" ? 0.55 : 0.75,
      maxOutputTokens: 4096,
      responseMimeType: "application/json",
    },
  };

  const candidateModels =
    cfg.provider === "aistudio"
      ? [cfg.textModel, "gemini-3-flash-preview", "gemini-3.1-flash-lite", "gemini-2.5-flash"]
      : [cfg.textModel, "gemini-3.5-flash-lite", "gemini-3-flash-preview"];
  const modelsToTry = Array.from(new Set(candidateModels.filter(Boolean)));

  let lastError = "Không thể gọi Gemini API.";
  for (const model of modelsToTry) {
    try {
      const result = await requestGeminiText(cfg, model, payload);
      if (result.ok) {
        const parsed = extractJsonObject(result.text);
        const rawConfig = parsed.config ?? parsed;
        const config = sanitizeSeasonalConfig(rawConfig, params.eventName);
        const summary =
          typeof parsed.summary === "string" && parsed.summary.trim()
            ? parsed.summary.trim().slice(0, 260)
            : params.mode === "refine"
              ? "Đã cập nhật hiệu ứng theo yêu cầu."
              : `Đã tạo hiệu ứng cho ${params.eventName}.`;
        const bannerPrompt =
          typeof parsed.bannerPrompt === "string" && parsed.bannerPrompt.trim()
            ? parsed.bannerPrompt.trim().slice(0, 500)
            : `Warm minimalist festive illustration banner for ${params.eventName}, warm memories and photo sharing with friends vibe, soft lighting, modern flat editorial illustration, clean composition, no text, no watermark, no logos`;

        return {
          config,
          summary,
          bannerPrompt,
          modelUsed: model,
          promptUsed,
        };
      }

      lastError = result.message;
      // Tự chuyển model dự phòng khi model chính không tồn tại, quá tải hoặc chạm rate limit
      if (result.status !== 404 && result.status !== 429 && result.status !== 503) {
        break;
      }
    } catch (err) {
      const errName = err instanceof Error ? err.name : "";
      lastError = err instanceof Error ? err.message : String(err);
      if (errName === "AbortError" || errName === "TimeoutError") {
        continue;
      }
      break;
    }
  }

  throw new AppError("GEMINI_GENERATE_FAILED", lastError.slice(0, 280), 502);
}

async function requestGeminiImage(
  cfg: GeminiConfig,
  model: string,
  bannerPrompt: string,
  includeImageConfig: boolean,
): Promise<
  | { ok: true; mimeType: string; dataB64: string }
  | { ok: false; status: number; message: string }
> {
  const { url, headers } = buildGeminiEndpoint(cfg, model);
  const generationConfig: Record<string, unknown> = {
    responseModalities: ["IMAGE", "TEXT"],
  };
  if (includeImageConfig) {
    generationConfig.imageConfig = { aspectRatio: "16:9" };
  }

  const res = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify({
      contents: [
        {
          role: "user",
          parts: [
            {
              text: `${bannerPrompt}. Wide 16:9 decorative banner, high aesthetic quality, soft warm palette, zero text, no letters, no watermark.`,
            },
          ],
        },
      ],
      generationConfig,
    }),
    signal: AbortSignal.timeout(GEMINI_IMAGE_TIMEOUT_MS),
    cache: "no-store",
  });

  const data = (await res.json().catch(() => ({}))) as {
    error?: { message?: string };
    candidates?: Array<{
      content?: {
        parts?: Array<{
          inlineData?: { mimeType?: string; data?: string };
          inline_data?: { mime_type?: string; data?: string };
        }>;
      };
    }>;
  };

  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      message: data.error?.message || `HTTP ${res.status}`,
    };
  }

  const parts = data.candidates?.[0]?.content?.parts ?? [];
  for (const part of parts) {
    const inline = part.inlineData ?? (part.inline_data
      ? { mimeType: part.inline_data.mime_type, data: part.inline_data.data }
      : undefined);
    if (inline?.data) {
      return {
        ok: true,
        mimeType: inline.mimeType || "image/png",
        dataB64: inline.data,
      };
    }
  }

  return {
    ok: false,
    status: 502,
    message: "Phản hồi ảnh từ Gemini không có dữ liệu hình ảnh.",
  };
}

/**
 * Sinh ảnh banner mùa lễ 16:9 bằng Gemini Image.
 * Nếu model ảnh chưa được mở trên gói Free Tier / báo quota, sẽ degrade mượt mà
 * (trả warning, vẫn giữ trọn vẹn hiệu ứng vector động).
 */
export async function generateSeasonalBannerImageWithGemini(
  bannerPrompt: string,
): Promise<GeneratedSeasonalBanner> {
  const cfg = getGeminiConfig();
  if (!cfg) {
    return {
      buffer: null,
      mimeType: null,
      modelUsed: null,
      warning: "Chưa cấu hình GEMINI_API_KEY.",
    };
  }

  const modelsToTry = Array.from(
    new Set(
      [cfg.imageModel, "gemini-3.1-flash-image", "gemini-3.1-flash-lite-image"].filter(Boolean),
    ),
  );

  let lastWarning = "Không thể sinh ảnh banner từ Gemini lúc này.";

  for (const model of modelsToTry) {
    try {
      let result = await requestGeminiImage(cfg, model, bannerPrompt, true);
      if (!result.ok && result.status === 400 && /imageConfig|aspectRatio/i.test(result.message)) {
        result = await requestGeminiImage(cfg, model, bannerPrompt, false);
      }

      if (result.ok) {
        const rawBuffer = Buffer.from(result.dataB64, "base64");
        const sanitized = await sanitizeAndCompressImage(rawBuffer);
        return {
          buffer: sanitized.buffer,
          mimeType: sanitized.mimeType,
          modelUsed: model,
          warning: null,
        };
      }

      if (result.status === 429 && /quota|billing/i.test(result.message)) {
        lastWarning =
          "Các model tạo ảnh (Nano Banana) yêu cầu bật Billing trên Google AI Studio / Google Cloud. Hiệu ứng động vector vẫn hoạt động bình thường.";
        break;
      }

      lastWarning = `Không tạo được ảnh banner (${result.message.slice(0, 140)}).`;
      if (result.status !== 404 && result.status !== 503) {
        break;
      }
    } catch (err) {
      lastWarning = `Lỗi tạo ảnh banner: ${(err instanceof Error ? err.message : String(err)).slice(0, 120)}`;
      break;
    }
  }

  return {
    buffer: null,
    mimeType: null,
    modelUsed: null,
    warning: lastWarning,
  };
}

/**
 * Điều phối tạo ảnh banner mùa lễ theo `SEASONAL_IMAGE_PROVIDER`:
 * - `auto` (mặc định): ưu tiên Cloudflare Workers AI (Flux-1-Schnell, miễn phí 10k Neurons/ngày),
 *   nếu chưa cấu hình hoặc lỗi thì fallback sang Gemini Image (Nano Banana).
 * - `cloudflare`: chỉ dùng Cloudflare Workers AI.
 * - `gemini`: chỉ dùng Gemini Image.
 * - `none`: tắt hẳn sinh ảnh AI (chỉ dùng hiệu ứng vector + upload tay).
 */
export async function generateSeasonalBannerAuto(
  bannerPrompt: string,
): Promise<GeneratedSeasonalBanner> {
  const mode = getSeasonalImageProvider();
  if (mode === "none") {
    return { buffer: null, mimeType: null, modelUsed: null, warning: null };
  }
  if (mode === "cloudflare") {
    return generateSeasonalBannerWithCloudflareAi(bannerPrompt);
  }
  if (mode === "gemini") {
    return generateSeasonalBannerImageWithGemini(bannerPrompt);
  }

  // mode === "auto"
  const cfReady = await isCloudflareAiAvailable();
  if (cfReady) {
    const cfResult = await generateSeasonalBannerWithCloudflareAi(bannerPrompt);
    if (cfResult.buffer) {
      return cfResult;
    }
    const geminiFallback = await generateSeasonalBannerImageWithGemini(bannerPrompt);
    if (geminiFallback.buffer) {
      return geminiFallback;
    }
    return {
      buffer: null,
      mimeType: null,
      modelUsed: null,
      warning: cfResult.warning || geminiFallback.warning,
    };
  }

  const geminiResult = await generateSeasonalBannerImageWithGemini(bannerPrompt);
  if (geminiResult.buffer) {
    return geminiResult;
  }

  return {
    buffer: null,
    mimeType: null,
    modelUsed: null,
    warning:
      "Chưa cấu hình CLOUDFLARE_AI_TOKEN (local) và Gemini Image cần Billing. Bạn có thể thêm CLOUDFLARE_AI_TOKEN để vẽ ảnh Flux miễn phí hoặc bấm 'Tải ảnh banner' từ máy.",
  };
}


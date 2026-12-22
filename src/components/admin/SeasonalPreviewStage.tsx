"use client";

import { Moon, Sparkles, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { SeasonalOverlay } from "@/components/theme/SeasonalOverlay";
import type { SeasonalEffectConfig } from "@/lib/seasonal/schema";

interface SeasonalPreviewStageProps {
  config: SeasonalEffectConfig | null;
  bannerUrl: string | null;
  seed: string;
  eventName: string;
}

export function SeasonalPreviewStage({
  config,
  bannerUrl,
  seed,
  eventName,
}: SeasonalPreviewStageProps) {
  const [previewMode, setPreviewMode] = useState<"dark" | "light">("dark");
  const [bannerImgFailed, setBannerImgFailed] = useState(false);

  useEffect(() => {
    setBannerImgFailed(false);
  }, [bannerUrl]);

  const isDark = previewMode === "dark";
  const stageBg = isDark ? "#171311" : "#FAF6EE";
  const cardBg = isDark ? "#211B18" : "#FFFDF9";
  const borderCol = isDark ? "#3A302B" : "#E5DBCC";
  const textPrimary = isDark ? "#F5EFE6" : "#2B211A";
  const textSecondary = isDark ? "#C5B7A8" : "#625347";
  const accent = config ? (isDark ? config.accentDark : config.accentLight) : "#C4492D";

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[var(--ink-secondary)]">
          Xem trước trực tiếp ({eventName})
        </span>
        <div className="inline-flex rounded-xl border border-[var(--border-paper)] bg-[var(--bg-paper)] p-0.5 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setPreviewMode("light")}
            className={`inline-flex min-h-8 items-center gap-1 rounded-lg px-2.5 ${
              !isDark
                ? "bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs"
                : "text-[var(--ink-muted)]"
            }`}
          >
            <Sun className="h-3.5 w-3.5" aria-hidden="true" />
            Sáng
          </button>
          <button
            type="button"
            onClick={() => setPreviewMode("dark")}
            className={`inline-flex min-h-8 items-center gap-1 rounded-lg px-2.5 ${
              isDark
                ? "bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs"
                : "text-[var(--ink-muted)]"
            }`}
          >
            <Moon className="h-3.5 w-3.5" aria-hidden="true" />
            Tối
          </button>
        </div>
      </div>

      <div
        className="relative h-[320px] sm:h-[340px] w-full overflow-hidden rounded-2xl border p-4 transition-colors"
        style={{ backgroundColor: stageBg, borderColor: borderCol, color: textPrimary }}
      >
        <SeasonalOverlay
          config={config}
          seed={seed}
          mode={previewMode}
          contained
        />

        <div className="relative z-20 flex h-full flex-col justify-between gap-3">
          {/* Mock Banner */}
          {config ? (
            <div
              className="relative overflow-hidden rounded-xl border"
              style={{ borderColor: borderCol, backgroundColor: cardBg }}
            >
              {bannerUrl && !bannerImgFailed ? (
                <div className="relative min-h-[116px] flex items-end p-3.5 text-white">
                  <img
                    src={bannerUrl}
                    alt={config.title}
                    onError={() => setBannerImgFailed(true)}
                    className="absolute inset-0 h-full w-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-r from-black/75 via-black/45 to-black/15" />
                  <div className="relative z-10 space-y-1 max-w-md">
                    <span
                      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold text-white"
                      style={{ backgroundColor: accent }}
                    >
                      <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
                      {config.badge}
                    </span>
                    <p className="text-sm font-bold leading-snug">{config.title}</p>
                    <p className="text-[11px] text-white/90 line-clamp-2">{config.subtitle}</p>
                  </div>
                </div>
              ) : (
                <div
                  className="p-3.5 space-y-1"
                  style={{
                    background: `linear-gradient(110deg, ${config.garlandColors[0]}18 0%, ${config.garlandColors[1]}14 55%, ${config.garlandColors[2]}18 100%)`,
                  }}
                >
                  <span
                    className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold text-white"
                    style={{ backgroundColor: accent }}
                  >
                    <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
                    {config.badge}
                  </span>
                  <p className="text-sm font-bold" style={{ color: textPrimary }}>
                    {config.title}
                  </p>
                  <p className="text-[11px]" style={{ color: textSecondary }}>
                    {config.subtitle}
                  </p>
                </div>
              )}
            </div>
          ) : (
            <div
              className="flex h-28 items-center justify-center rounded-xl border border-dashed text-xs"
              style={{ borderColor: borderCol, color: textSecondary }}
            >
              Chưa có bản hiệu ứng. Bấm &ldquo;Tạo mới bằng Gemini&rdquo; ở bên dưới.
            </div>
          )}

          {/* Mock Lobby Card strip */}
          <div className="grid grid-cols-2 gap-2.5">
            {["Cà phê cuối tuần", "Ăn trưa văn phòng"].map((sample) => (
              <div
                key={sample}
                className="rounded-xl border p-3 space-y-1"
                style={{ backgroundColor: cardBg, borderColor: borderCol }}
              >
                <div
                  className="h-2 w-12 rounded-full opacity-70"
                  style={{ backgroundColor: accent }}
                />
                <p className="text-xs font-bold" style={{ color: textPrimary }}>
                  {sample}
                </p>
                <p className="text-[10px]" style={{ color: textSecondary }}>
                  Đang mở · 24h
                </p>
              </div>
            ))}
          </div>

          {config && (
            <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
              <span
                className="rounded-full px-2 py-0.5 border"
                style={{ backgroundColor: cardBg, borderColor: borderCol, color: textSecondary }}
              >
                Chuyển động: {config.motion}
              </span>
              <span
                className="rounded-full px-2 py-0.5 border"
                style={{ backgroundColor: cardBg, borderColor: borderCol, color: textSecondary }}
              >
                Mật độ: {config.densityDesktop} PC / {config.densityMobile} mobile
              </span>
              <span
                className="rounded-full px-2 py-0.5 border"
                style={{ backgroundColor: cardBg, borderColor: borderCol, color: textSecondary }}
              >
                Tốc độ: {config.speedSecondsMin}–{config.speedSecondsMax}s
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}


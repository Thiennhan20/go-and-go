"use client";

import { BrandMark } from "@/components/ui/BrandMark";
import { getReadableTextOnHex } from "@/lib/seasonal/color";
import { SeasonalShapeIcon } from "./SeasonalOverlay";
import { useTheme } from "./ThemeProvider";

interface SeasonalFullPageLoadingProps {
  variant?: "route" | "curtain";
  fadingOut?: boolean;
  onSkip?: () => void;
}

const LOADER_PARTICLE_SLOTS = [
  { left: "12%", top: "18%", size: 18, delay: "0s", duration: "4.6s" },
  { left: "82%", top: "20%", size: 16, delay: "-1.1s", duration: "5.2s" },
  { left: "22%", top: "74%", size: 15, delay: "-2.3s", duration: "5.4s" },
  { left: "78%", top: "72%", size: 19, delay: "-0.7s", duration: "4.8s" },
  { left: "34%", top: "14%", size: 13, delay: "-1.9s", duration: "5.8s" },
  { left: "66%", top: "82%", size: 14, delay: "-2.8s", duration: "5.1s" },
  { left: "10%", top: "50%", size: 14, delay: "-1.4s", duration: "5.6s" },
  { left: "90%", top: "48%", size: 15, delay: "-3.1s", duration: "4.9s" },
] as const;

export function SeasonalFullPageLoading({
  variant = "route",
  fadingOut = false,
  onSkip,
}: SeasonalFullPageLoadingProps) {
  const { seasonal, mode } = useTheme();
  const isSeasonal = Boolean(seasonal?.active && seasonal.config);
  const config = isSeasonal ? seasonal!.config! : null;
  const isDark = mode === "dark";

  const accent = config
    ? isDark
      ? config.accentDark
      : config.accentLight
    : "var(--accent-brick-solid)";
  const badgeInk = config ? getReadableTextOnHex(accent) : "#FFFFFF";
  const garlandGradient = config
    ? `linear-gradient(90deg, ${config.garlandColors[0]} 0%, ${config.garlandColors[1]} 50%, ${config.garlandColors[2]} 100%)`
    : "var(--accent-brick-solid)";
  const primaryParticle = config?.particles?.[0] ?? null;

  const isCurtain = variant === "curtain";

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={isSeasonal ? `Đang tải — ${config!.badge}` : "Đang tải Đi Đâu Đây"}
      onClick={isCurtain ? onSkip : undefined}
      className={`${
        isCurtain
          ? "fixed inset-0 z-[70] cursor-pointer transition-opacity duration-200"
          : "relative"
      } flex min-h-dvh flex-col items-center justify-center overflow-hidden bg-[var(--bg-paper)] px-6 text-center text-[var(--ink-primary)] ${
        fadingOut ? "pointer-events-none opacity-0" : "opacity-100"
      }`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[3px]"
        style={{ background: garlandGradient }}
      />

      {config && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background: `radial-gradient(circle at 50% 42%, ${config.garlandColors[0]}14 0%, ${config.garlandColors[1]}0A 38%, transparent 70%)`,
          }}
        />
      )}

      {isCurtain && config && primaryParticle && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
          {LOADER_PARTICLE_SLOTS.slice(0, 4).map((slot, idx) => {
            const spec = config.particles[idx % config.particles.length] ?? primaryParticle;
            const color = isDark ? spec.colorDark : spec.colorLight;
            return (
              <span
                key={idx}
                className="seasonal-particle seasonal-motion-sparkle"
                style={{
                  left: slot.left,
                  top: slot.top,
                  animationDuration: slot.duration,
                  animationDelay: slot.delay,
                  opacity: isDark ? 0.42 : 0.48,
                }}
              >
                <SeasonalShapeIcon
                  shape={spec.shape}
                  size={slot.size}
                  color={color}
                  customSvg={spec.customSvg}
                />
              </span>
            );
          })}
        </div>
      )}

      <div className="relative z-10 flex flex-col items-center gap-4">
        <div className="relative flex h-20 w-20 items-center justify-center rounded-3xl border border-[var(--border-paper)] bg-[var(--bg-surface)] shadow-md">
          <div className="animate-seasonal-sway">
            <BrandMark className="h-12 w-12" />
          </div>

          {config && primaryParticle && (
            <span
              aria-hidden="true"
              className="absolute -right-2 -top-2 flex h-8 w-8 items-center justify-center rounded-full border-2 border-[var(--bg-paper)] bg-[var(--bg-surface)] shadow-sm"
            >
              <SeasonalShapeIcon
                shape={primaryParticle.shape}
                size={16}
                color={isDark ? primaryParticle.colorDark : primaryParticle.colorLight}
                customSvg={primaryParticle.customSvg}
              />
            </span>
          )}
        </div>

        <div className="space-y-1.5">
          <p className="text-lg font-bold tracking-[-0.02em] text-[var(--ink-primary)]">
            Đi Đâu Đây
          </p>

          {config ? (
            <>
              <span
                className="inline-flex items-center rounded-full px-3 py-0.5 text-xs font-semibold"
                style={{ backgroundColor: accent, color: badgeInk }}
              >
                {config.badge}
              </span>
              <p className="mx-auto max-w-xs text-xs font-medium text-[var(--ink-secondary)]">
                {isCurtain ? config.title : "Đang tải khoảnh khắc…"}
              </p>
            </>
          ) : (
            <p className="text-xs font-medium text-[var(--ink-secondary)]">
              Đang tải khoảnh khắc…
            </p>
          )}
        </div>

        <div
          aria-hidden="true"
          className="relative h-1 w-40 overflow-hidden rounded-full bg-[var(--bg-subtle)]"
        >
          <div
            className="animate-seasonal-bar h-full w-2/5 rounded-full"
            style={{ background: garlandGradient }}
          />
        </div>

        {isCurtain && (
          <p className="pt-1 text-[11px] font-medium text-[var(--ink-muted)]">
            Chạm để bỏ qua
          </p>
        )}
      </div>

      <span className="sr-only">
        {isSeasonal ? `Đang tải không khí ${config!.badge}…` : "Đang tải trang…"}
      </span>
    </div>
  );
}


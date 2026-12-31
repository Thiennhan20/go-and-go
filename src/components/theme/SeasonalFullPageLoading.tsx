"use client";

import { BrandMark } from "@/components/ui/BrandMark";
import { getReadableTextOnHex } from "@/lib/seasonal/color";
import { SeasonalShapeIcon } from "./SeasonalOverlay";
import { useTheme } from "./ThemeProvider";

interface SeasonalFullPageLoadingProps {
  overlay?: boolean;
  fadingOut?: boolean;
  onSkip?: () => void;
  className?: string;
  dataActive?: boolean;
}

const AMBIENT_PARTICLE_SLOTS = [
  { left: "12%", top: "18%", size: 18, delay: "0s", duration: "4.6s" },
  { left: "82%", top: "20%", size: 16, delay: "-1.1s", duration: "5.2s" },
  { left: "22%", top: "74%", size: 15, delay: "-2.3s", duration: "5.4s" },
  { left: "78%", top: "72%", size: 19, delay: "-0.7s", duration: "4.8s" },
] as const;

export function SeasonalFullPageLoading({
  overlay = false,
  fadingOut = false,
  onSkip,
  className = "",
  dataActive,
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

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={isSeasonal ? `Đang tải — ${config!.badge}` : "Đang tải Đi Đâu Đây"}
      data-active={dataActive ? "true" : undefined}
      onClick={overlay ? onSkip : undefined}
      className={`${
        overlay
          ? "fixed inset-0 z-[70] cursor-pointer transition-opacity duration-200 ease-out"
          : "relative"
      } flex min-h-dvh flex-col items-center justify-center overflow-hidden bg-[var(--bg-paper)] px-6 text-center text-[var(--ink-primary)] ${
        fadingOut ? "pointer-events-none opacity-0" : "opacity-100"
      } ${className}`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[3px]"
        style={{ background: garlandGradient }}
      />

      {config && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 transition-opacity duration-200"
          style={{
            background: `radial-gradient(circle at 50% 42%, ${config.garlandColors[0]}14 0%, ${config.garlandColors[1]}0A 38%, transparent 70%)`,
          }}
        />
      )}

      {overlay && config && primaryParticle && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden transition-opacity duration-200"
        >
          {AMBIENT_PARTICLE_SLOTS.map((slot, idx) => {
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
              className="absolute -right-2 -top-2 flex h-8 w-8 items-center justify-center rounded-full border-2 border-[var(--bg-paper)] bg-[var(--bg-surface)] shadow-sm transition-opacity duration-200"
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

          <div className="flex min-h-6 items-center justify-center">
            {config && (
              <span
                className="inline-flex items-center rounded-full px-3 py-0.5 text-xs font-semibold transition-opacity duration-200"
                style={{ backgroundColor: accent, color: badgeInk }}
              >
                {config.badge}
              </span>
            )}
          </div>

          <p className="mx-auto max-w-xs text-xs font-medium text-[var(--ink-secondary)]">
            {overlay && config ? config.title : "Đang tải khoảnh khắc…"}
          </p>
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

        {overlay && (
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

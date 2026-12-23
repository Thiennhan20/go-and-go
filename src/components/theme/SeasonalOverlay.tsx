"use client";

import { Snowflake } from "lucide-react";
import { type CSSProperties, memo, useMemo } from "react";
import {
  buildDeterministicParticles,
  type SafeSvgElement,
  type SeasonalEffectConfig,
  type SeasonalShapePreset,
} from "@/lib/seasonal/schema";
import type { ColorMode } from "@/lib/theme/seasonal";

interface SeasonalOverlayProps {
  config: SeasonalEffectConfig | null;
  seed?: string;
  mode?: ColorMode;
  contained?: boolean;
}

function SafeCustomSvg({
  elements,
  size,
  color,
}: {
  elements: SafeSvgElement[];
  size: number;
  color: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      {elements.map((el, idx) => {
        const key = `${el.tag}-${idx}`;
        const common = {
          fill: el.fill ?? color,
          stroke: el.stroke,
          strokeWidth: el.strokeWidth,
          opacity: el.opacity,
        };
        switch (el.tag) {
          case "path":
            return <path key={key} d={el.d} {...common} />;
          case "circle":
            return <circle key={key} cx={el.cx} cy={el.cy} r={el.r} {...common} />;
          case "ellipse":
            return (
              <ellipse
                key={key}
                cx={el.cx}
                cy={el.cy}
                rx={el.rx}
                ry={el.ry}
                {...common}
              />
            );
          case "polygon":
            return <polygon key={key} points={el.points} {...common} />;
          case "rect":
            return (
              <rect
                key={key}
                x={el.x}
                y={el.y}
                width={el.width}
                height={el.height}
                rx={el.rx}
                {...common}
              />
            );
          default:
            return null;
        }
      })}
    </svg>
  );
}

function PresetShape({
  shape,
  size,
  color,
  customSvg,
}: {
  shape: SeasonalShapePreset;
  size: number;
  color: string;
  customSvg?: SafeSvgElement[];
}) {
  if (shape === "custom_svg" && customSvg && customSvg.length > 0) {
    return <SafeCustomSvg elements={customSvg} size={size} color={color} />;
  }

  switch (shape) {
    case "snowflake":
      return <Snowflake size={size} strokeWidth={1.8} style={{ color }} />;
    case "blossom":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="6.5" r="4" fill={color} opacity="0.9" />
          <circle cx="17.2" cy="10.2" r="4" fill={color} opacity="0.9" />
          <circle cx="15.2" cy="16.3" r="4" fill={color} opacity="0.9" />
          <circle cx="8.8" cy="16.3" r="4" fill={color} opacity="0.9" />
          <circle cx="6.8" cy="10.2" r="4" fill={color} opacity="0.9" />
          <circle cx="12" cy="12" r="2.6" fill="#FDE68A" />
        </svg>
      );
    case "petal":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M12 3C16.5 6.5 18.5 12 12 21C5.5 12 7.5 6.5 12 3Z"
            fill={color}
            opacity="0.88"
          />
        </svg>
      );
    case "heart":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M12 20.5C12 20.5 4 15 4 9.2C4 6.3 6.2 4.2 8.9 4.2C10.5 4.2 11.4 5 12 6C12.6 5 13.5 4.2 15.1 4.2C17.8 4.2 20 6.3 20 9.2C20 15 12 20.5 12 20.5Z"
            fill={color}
          />
        </svg>
      );
    case "lantern":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <line x1="12" y1="2" x2="12" y2="5" stroke="#F5C26B" strokeWidth="1.8" />
          <ellipse cx="12" cy="12" rx="7" ry="6.5" fill={color} />
          <rect x="8.5" y="4.5" width="7" height="2" rx="1" fill="#F5C26B" />
          <rect x="9" y="17.5" width="6" height="2" rx="1" fill="#F5C26B" />
          <line x1="12" y1="19.5" x2="12" y2="22.5" stroke="#F5C26B" strokeWidth="1.6" />
        </svg>
      );
    case "star":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <polygon
            points="12,2.5 14.9,8.7 21.7,9.5 16.6,14.2 18,21 12,17.6 6,21 7.4,14.2 2.3,9.5 9.1,8.7"
            fill={color}
          />
        </svg>
      );
    case "leaf":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M19.5 4.5C12.5 4.5 6 8.2 4.5 19.5C15.8 18 19.5 11.5 19.5 4.5Z"
            fill={color}
          />
          <path d="M5 19L15 9" stroke="#FFF8E7" strokeWidth="1.2" opacity="0.65" />
        </svg>
      );
    case "spark":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M12 2L14.2 9.8L22 12L14.2 14.2L12 22L9.8 14.2L2 12L9.8 9.8L12 2Z"
            fill={color}
          />
        </svg>
      );
    case "ribbon":
      return (
        <span
          className="block rounded-[2px]"
          style={{
            width: Math.max(4, Math.round(size * 0.85)),
            height: Math.max(6, Math.round(size * 0.42)),
            backgroundColor: color,
          }}
        />
      );
    case "bat":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M12 10L10.5 8L9 10C6.5 8 4 8.5 2 11C4.5 11.5 6 12.8 7 15C8.5 13.5 10 13.5 12 15.5C14 13.5 15.5 13.5 17 15C18 12.8 19.5 11.5 22 11C20 8.5 17.5 8 15 10L13.5 8L12 10Z"
            fill={color}
          />
        </svg>
      );
    case "pumpkin":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="10.8" y="3.5" width="2.4" height="4" rx="1" fill="#4D7C0F" />
          <ellipse cx="12" cy="13.5" rx="8" ry="6.2" fill={color} />
          <ellipse cx="12" cy="13.5" rx="4" ry="6.2" fill="#000000" opacity="0.12" />
        </svg>
      );
    case "dot":
    default:
      return (
        <span
          className="block rounded-full"
          style={{
            width: size,
            height: size,
            background: color,
            boxShadow: `0 0 ${Math.max(2, Math.round(size * 0.6))}px ${color}`,
          }}
        />
      );
  }
}

export function SeasonalShapeIcon({
  shape,
  size,
  color,
  customSvg,
}: {
  shape: SeasonalShapePreset;
  size: number;
  color: string;
  customSvg?: SafeSvgElement[];
}) {
  return <PresetShape shape={shape} size={size} color={color} customSvg={customSvg} />;
}

export const SeasonalOverlay = memo(function SeasonalOverlay({
  config,
  seed = "seasonal",
  mode = "light",
  contained = false,
}: SeasonalOverlayProps) {
  const particles = useMemo(() => {
    if (!config) return [];
    return buildDeterministicParticles(config, seed);
  }, [config, seed]);

  if (!config || particles.length === 0) {
    return null;
  }

  const baseOpacity = mode === "dark" ? config.opacityDark : config.opacityLight;
  const garlandGradient = `linear-gradient(90deg, ${config.garlandColors[0]} 0%, ${config.garlandColors[1]} 50%, ${config.garlandColors[2]} 100%)`;

  return (
    <div
      aria-hidden="true"
      style={contained ? undefined : { contain: "strict" }}
      className={`pointer-events-none overflow-hidden ${
        contained ? "absolute inset-0 z-10 rounded-xl" : "fixed inset-0 z-40"
      }`}
    >
      <div
        className="h-[3px] w-full opacity-90"
        style={{ background: garlandGradient }}
      />
      {particles.map((p) => {
        const color = mode === "dark" ? p.colorDark : p.colorLight;
        const opacity = Number((baseOpacity * p.opacityFactor).toFixed(2));
        const motionClass = `seasonal-particle seasonal-motion-${config.motion}${
          contained ? " seasonal-contained" : ""
        }${p.hideOnMobile && !contained ? " hidden sm:block" : ""}`;

        return (
          <span
            key={p.id}
            className={motionClass}
            style={
              {
                left: `${p.leftPct}%`,
                top: config.motion === "sparkle" ? `${p.topPct}%` : undefined,
                animationDuration: `${p.durationSec}s`,
                animationDelay: `${p.delaySec}s`,
                "--p-color": color,
                "--p-opacity": opacity,
                "--p-drift": `${p.driftPx}px`,
                "--p-rot": `${p.rotationDeg}deg`,
              } as CSSProperties
            }
          >
            <PresetShape
              shape={p.shape}
              size={p.size}
              color={color}
              customSvg={p.customSvg}
            />
          </span>
        );
      })}
    </div>
  );
});

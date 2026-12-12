import { Snowflake } from "lucide-react";
import type { CSSProperties } from "react";
import type { SeasonThemeId } from "@/lib/theme/seasonal";

interface SnowflakeSpec {
  left: number;
  size: number;
  opacity: number;
  duration: number;
  delay: number;
  drift: number;
  crystal?: boolean;
}

const MOBILE_FLAKE_COUNT = 10;

const SNOWFLAKES: SnowflakeSpec[] = [
  { left: 3, size: 4, opacity: 0.72, duration: 15, delay: -2, drift: 13 },
  { left: 8, size: 6, opacity: 0.82, duration: 18, delay: -12, drift: -15 },
  { left: 15, size: 11, opacity: 0.86, duration: 22, delay: -7, drift: 22, crystal: true },
  { left: 21, size: 4, opacity: 0.61, duration: 14, delay: -11, drift: -12 },
  { left: 27, size: 5, opacity: 0.75, duration: 17, delay: -8, drift: 17 },
  { left: 34, size: 4, opacity: 0.67, duration: 13, delay: -12, drift: -14 },
  { left: 40, size: 12, opacity: 0.88, duration: 24, delay: -14, drift: -24, crystal: true },
  { left: 46, size: 6, opacity: 0.81, duration: 19, delay: -4, drift: 18 },
  { left: 52, size: 3, opacity: 0.62, duration: 15, delay: -11, drift: -11 },
  { left: 58, size: 5, opacity: 0.76, duration: 16, delay: -6, drift: 19 },
  { left: 64, size: 10, opacity: 0.82, duration: 21, delay: -5, drift: 23, crystal: true },
  { left: 71, size: 4, opacity: 0.65, duration: 13, delay: -7, drift: -13 },
  { left: 77, size: 7, opacity: 0.85, duration: 17, delay: -1, drift: 16 },
  { left: 83, size: 4, opacity: 0.63, duration: 14, delay: -12, drift: -15 },
  { left: 89, size: 11, opacity: 0.84, duration: 23, delay: -10, drift: 19, crystal: true },
  { left: 96, size: 5, opacity: 0.75, duration: 18, delay: -11, drift: -17 },
  { left: 6, size: 5, opacity: 0.72, duration: 16, delay: -13, drift: 17 },
  { left: 12, size: 3, opacity: 0.62, duration: 13, delay: -5, drift: -13 },
  { left: 19, size: 6, opacity: 0.79, duration: 18, delay: -16, drift: 21 },
  { left: 24, size: 13, opacity: 0.89, duration: 25, delay: -4, drift: -27, crystal: true },
  { left: 32, size: 4, opacity: 0.66, duration: 15, delay: -7, drift: 12 },
  { left: 42, size: 5, opacity: 0.75, duration: 16, delay: -11, drift: -19 },
  { left: 48, size: 6, opacity: 0.80, duration: 19, delay: -16, drift: 22 },
  { left: 56, size: 12, opacity: 0.85, duration: 22, delay: -12, drift: -26, crystal: true },
  { left: 62, size: 4, opacity: 0.66, duration: 14, delay: -3, drift: 15 },
  { left: 74, size: 5, opacity: 0.73, duration: 16, delay: -10, drift: -20 },
  { left: 86, size: 6, opacity: 0.81, duration: 19, delay: -5, drift: 18 },
  { left: 93, size: 10, opacity: 0.80, duration: 24, delay: -19, drift: -25, crystal: true },
];

export function SeasonalOverlay({ season }: { season: SeasonThemeId }) {
  if (season !== "christmas") {
    return null;
  }

  return (
    <div
      aria-hidden="true"
      style={{ contain: "strict" }}
      className="pointer-events-none fixed inset-0 z-40 overflow-hidden"
    >
      <div className="seasonal-garland-bar" />
      {SNOWFLAKES.map((flake, index) => (
        <span
          key={flake.left}
          className={`seasonal-snowflake ${flake.crystal ? "seasonal-snowflake-crystal" : "seasonal-snowflake-dot"}${index >= MOBILE_FLAKE_COUNT ? " hidden sm:block" : ""}`}
          style={
            {
              left: `${flake.left}%`,
              width: flake.size,
              height: flake.size,
              animationDuration: `${flake.duration}s`,
              animationDelay: `${flake.delay}s`,
              "--snow-opacity": flake.opacity,
              "--snow-drift": `${flake.drift}px`,
            } as CSSProperties
          }
        >
          {flake.crystal && <Snowflake size={flake.size} />}
        </span>
      ))}
    </div>
  );
}


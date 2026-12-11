export type ColorMode = "light" | "dark";
export type SeasonThemeId = "none" | "christmas";

export const THEME_STORAGE_KEY = "go-and-go-theme";

export interface SeasonDefinition {
  id: SeasonThemeId;
  name: string;
  splashBadge: string;
  splashTitle: string;
  splashSubtitle: string;
}

const SEASON_DEFINITIONS: Record<SeasonThemeId, SeasonDefinition> = {
  none: {
    id: "none",
    name: "Mặc định",
    splashBadge: "",
    splashTitle: "Đi Đâu Đây",
    splashSubtitle: "",
  },
  christmas: {
    id: "christmas",
    name: "Mùa đông Giáng Sinh",
    splashBadge: "Giáng Sinh An Lành",
    splashTitle: "Đi Đâu Đây",
    splashSubtitle: "Mùa đông này đi đâu cùng nhau?",
  },
};

function getVietnamMonthDay(now: Date): { month: number; day: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Ho_Chi_Minh",
    month: "numeric",
    day: "numeric",
  }).formatToParts(now);

  const month = Number(parts.find((p) => p.type === "month")?.value ?? "0");
  const day = Number(parts.find((p) => p.type === "day")?.value ?? "0");
  return { month, day };
}

/**
 * Xác định chủ đề sự kiện theo biến môi trường NEXT_PUBLIC_SEASON_THEME
 * hoặc tự động theo lịch Việt Nam (01/12 – 28/12 bật Giáng Sinh).
 */
export function resolveScheduledSeason(now: Date = new Date()): SeasonThemeId {
  const override = process.env.NEXT_PUBLIC_SEASON_THEME?.trim().toLowerCase();
  if (override === "none" || override === "off") {
    return "none";
  }
  if (override === "christmas") {
    return "christmas";
  }

  const { month, day } = getVietnamMonthDay(now);
  if (month === 12 && day >= 1 && day <= 28) {
    return "christmas";
  }
  return "none";
}

export function getSeasonDefinition(season: SeasonThemeId): SeasonDefinition {
  return SEASON_DEFINITIONS[season] ?? SEASON_DEFINITIONS.none;
}


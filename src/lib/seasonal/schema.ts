export type SeasonalMotion = "fall" | "float_up" | "sparkle" | "confetti";

export type SeasonalShapePreset =
  | "dot"
  | "snowflake"
  | "blossom"
  | "petal"
  | "heart"
  | "lantern"
  | "star"
  | "leaf"
  | "spark"
  | "ribbon"
  | "bat"
  | "pumpkin"
  | "custom_svg";

export type SafeSvgElement =
  | { tag: "path"; d: string; fill?: string; stroke?: string; strokeWidth?: number; opacity?: number }
  | { tag: "circle"; cx: number; cy: number; r: number; fill?: string; stroke?: string; strokeWidth?: number; opacity?: number }
  | { tag: "ellipse"; cx: number; cy: number; rx: number; ry: number; fill?: string; stroke?: string; strokeWidth?: number; opacity?: number }
  | { tag: "polygon"; points: string; fill?: string; stroke?: string; strokeWidth?: number; opacity?: number }
  | { tag: "rect"; x: number; y: number; width: number; height: number; rx?: number; fill?: string; stroke?: string; strokeWidth?: number; opacity?: number };

export interface SeasonalParticleSpec {
  shape: SeasonalShapePreset;
  weight: number;
  minSize: number;
  maxSize: number;
  colorLight: string;
  colorDark: string;
  customSvg?: SafeSvgElement[];
}

export interface SeasonalEffectConfig {
  badge: string;
  title: string;
  subtitle: string;
  motion: SeasonalMotion;
  densityDesktop: number;
  densityMobile: number;
  speedSecondsMin: number;
  speedSecondsMax: number;
  driftPx: number;
  opacityLight: number;
  opacityDark: number;
  garlandColors: [string, string, string];
  accentLight: string;
  accentDark: string;
  particles: SeasonalParticleSpec[];
}

export const SEASONAL_BANNER_DISMISSED_COOKIE = "tdd_seasonal_dismissed";

export function buildSeasonalBannerEventKey(
  eventId: string | null | undefined,
  revisionId: string | null | undefined,
): string | null {
  if (!eventId && !revisionId) return null;
  return `${eventId ?? ""}_${revisionId ?? ""}`;
}

export interface ActiveSeasonalPayload {
  active: boolean;
  eventId: string | null;
  slug: string | null;
  name: string | null;
  revisionId: string | null;
  version: number | null;
  startsAt: string | null;
  endsAt: string | null;
  bannerUrl: string | null;
  config: SeasonalEffectConfig | null;
  isPinned?: boolean;
  nextStartsAt?: string | null;
}

export interface SchedulableSeasonalEvent {
  id: string;
  isEnabled: boolean;
  autoGenerate: boolean;
  activeRevisionId: string | null;
  startsAt: string;
  endsAt: string;
  leadDays: number;
  retryCount: number;
}

export interface GeneratedParticleInstance {
  id: string;
  shape: SeasonalShapePreset;
  customSvg?: SafeSvgElement[];
  colorLight: string;
  colorDark: string;
  leftPct: number;
  topPct: number;
  size: number;
  opacityFactor: number;
  durationSec: number;
  delaySec: number;
  driftPx: number;
  rotationDeg: number;
  hideOnMobile: boolean;
}

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const SAFE_PATH_D_RE = /^[mMlLhHvVcCsSqQtTzZ0-9eE.,\s+\-]{1,600}$/;
const SAFE_POINTS_RE = /^[0-9eE.,\s+\-]{1,240}$/;

const VALID_MOTIONS = new Set<SeasonalMotion>(["fall", "float_up", "sparkle", "confetti"]);
const VALID_SHAPES = new Set<SeasonalShapePreset>([
  "dot",
  "snowflake",
  "blossom",
  "petal",
  "heart",
  "lantern",
  "star",
  "leaf",
  "spark",
  "ribbon",
  "bat",
  "pumpkin",
  "custom_svg",
]);

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function sanitizeHexColor(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  return HEX_COLOR_RE.test(trimmed) ? trimmed.toUpperCase() : fallback;
}

function sanitizeShortText(value: unknown, maxLen: number, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const clean = value.replace(/\s+/g, " ").trim().slice(0, maxLen);
  return clean || fallback;
}

function sanitizePaintValue(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim().toLowerCase();
  if (trimmed === "none" || trimmed === "currentcolor") {
    return trimmed === "none" ? "none" : "currentColor";
  }
  return HEX_COLOR_RE.test(trimmed) ? trimmed.toUpperCase() : undefined;
}

function sanitizeSafeSvgElements(raw: unknown): SafeSvgElement[] {
  if (!Array.isArray(raw)) return [];
  const safe: SafeSvgElement[] = [];

  for (const item of raw) {
    if (safe.length >= 6 || !item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const tag = typeof obj.tag === "string" ? obj.tag.toLowerCase() : "";
    const fill = sanitizePaintValue(obj.fill);
    const stroke = sanitizePaintValue(obj.stroke);
    const strokeWidth =
      obj.strokeWidth !== undefined ? clampNumber(obj.strokeWidth, 0.5, 4, 1.5) : undefined;
    const opacity =
      obj.opacity !== undefined ? clampNumber(obj.opacity, 0.1, 1, 1) : undefined;

    if (tag === "path" && typeof obj.d === "string") {
      const d = obj.d.trim();
      if (!SAFE_PATH_D_RE.test(d)) continue;
      safe.push({ tag: "path", d, fill, stroke, strokeWidth, opacity });
    } else if (tag === "circle") {
      safe.push({
        tag: "circle",
        cx: clampNumber(obj.cx, 0, 24, 12),
        cy: clampNumber(obj.cy, 0, 24, 12),
        r: clampNumber(obj.r, 0.5, 11.5, 4),
        fill,
        stroke,
        strokeWidth,
        opacity,
      });
    } else if (tag === "ellipse") {
      safe.push({
        tag: "ellipse",
        cx: clampNumber(obj.cx, 0, 24, 12),
        cy: clampNumber(obj.cy, 0, 24, 12),
        rx: clampNumber(obj.rx, 0.5, 11.5, 5),
        ry: clampNumber(obj.ry, 0.5, 11.5, 3),
        fill,
        stroke,
        strokeWidth,
        opacity,
      });
    } else if (tag === "polygon" && typeof obj.points === "string") {
      const points = obj.points.trim();
      if (!SAFE_POINTS_RE.test(points)) continue;
      safe.push({ tag: "polygon", points, fill, stroke, strokeWidth, opacity });
    } else if (tag === "rect") {
      safe.push({
        tag: "rect",
        x: clampNumber(obj.x, 0, 22, 6),
        y: clampNumber(obj.y, 0, 22, 6),
        width: clampNumber(obj.width, 1, 22, 12),
        height: clampNumber(obj.height, 1, 22, 12),
        rx: obj.rx !== undefined ? clampNumber(obj.rx, 0, 10, 2) : undefined,
        fill,
        stroke,
        strokeWidth,
        opacity,
      });
    }
  }

  return safe;
}

export function sanitizeSeasonalConfig(
  raw: unknown,
  fallbackTitle: string = "Chào mùa lễ hội!",
): SeasonalEffectConfig {
  const input = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};

  const motionRaw = typeof input.motion === "string" ? input.motion.trim().toLowerCase() : "fall";
  const motion: SeasonalMotion = VALID_MOTIONS.has(motionRaw as SeasonalMotion)
    ? (motionRaw as SeasonalMotion)
    : "fall";

  const densityDesktop = Math.round(clampNumber(input.densityDesktop, 8, 32, 22));
  const densityMobile = Math.round(clampNumber(input.densityMobile, 4, 12, 9));
  const speedSecondsMin = Math.round(clampNumber(input.speedSecondsMin, 8, 28, 12));
  const speedSecondsMax = Math.round(
    Math.max(speedSecondsMin + 2, clampNumber(input.speedSecondsMax, 12, 36, 22)),
  );
  const driftPx = Math.round(clampNumber(input.driftPx, 4, 48, 22));
  const opacityLight = Number(clampNumber(input.opacityLight, 0.25, 0.95, 0.8).toFixed(2));
  const opacityDark = Number(clampNumber(input.opacityDark, 0.2, 0.9, 0.72).toFixed(2));

  const garlandRaw = Array.isArray(input.garlandColors) ? input.garlandColors : [];
  const garlandColors: [string, string, string] = [
    sanitizeHexColor(garlandRaw[0], "#C4492D"),
    sanitizeHexColor(garlandRaw[1], "#C89B3C"),
    sanitizeHexColor(garlandRaw[2], "#1E5B3A"),
  ];

  const accentLight = sanitizeHexColor(input.accentLight, garlandColors[0]);
  const accentDark = sanitizeHexColor(input.accentDark, "#E06244");

  const particlesRaw = Array.isArray(input.particles) ? input.particles : [];
  const particles: SeasonalParticleSpec[] = [];

  for (const item of particlesRaw) {
    if (particles.length >= 4 || !item || typeof item !== "object") continue;
    const p = item as Record<string, unknown>;
    const shapeRaw = typeof p.shape === "string" ? p.shape.trim().toLowerCase() : "dot";
    let shape: SeasonalShapePreset = VALID_SHAPES.has(shapeRaw as SeasonalShapePreset)
      ? (shapeRaw as SeasonalShapePreset)
      : "dot";

    const customSvg = shape === "custom_svg" ? sanitizeSafeSvgElements(p.customSvg) : undefined;
    if (shape === "custom_svg" && (!customSvg || customSvg.length === 0)) {
      shape = "spark";
    }

    const minSize = Math.round(clampNumber(p.minSize, 3, 18, 6));
    const maxSize = Math.round(Math.max(minSize, clampNumber(p.maxSize, 4, 22, 12)));

    particles.push({
      shape,
      weight: Math.round(clampNumber(p.weight, 1, 6, 1)),
      minSize,
      maxSize,
      colorLight: sanitizeHexColor(p.colorLight, accentLight),
      colorDark: sanitizeHexColor(p.colorDark, accentDark),
      ...(customSvg && customSvg.length > 0 ? { customSvg } : {}),
    });
  }

  if (particles.length === 0) {
    particles.push({
      shape: "spark",
      weight: 2,
      minSize: 6,
      maxSize: 12,
      colorLight: accentLight,
      colorDark: accentDark,
    });
  }

  return {
    badge: sanitizeShortText(input.badge, 40, "Mùa lễ hội"),
    title: sanitizeShortText(input.title, 72, fallbackTitle.slice(0, 72)),
    subtitle: sanitizeShortText(
      input.subtitle,
      140,
      "Mở phòng cùng bạn bè, chia sẻ khoảnh khắc và lưu giữ kỷ niệm trên Đi Đâu Đây.",
    ),
    motion,
    densityDesktop,
    densityMobile,
    speedSecondsMin,
    speedSecondsMax,
    driftPx,
    opacityLight,
    opacityDark,
    garlandColors,
    accentLight,
    accentDark,
    particles,
  };
}

function hashSeed(str: string): number {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i += 1) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return (h ^ (h >>> 16)) >>> 0;
}

function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildDeterministicParticles(
  config: SeasonalEffectConfig,
  seed: string = "seasonal",
): GeneratedParticleInstance[] {
  const rng = createRng(hashSeed(seed));
  const pool: SeasonalParticleSpec[] = [];
  for (const spec of config.particles) {
    const count = Math.max(1, Math.min(6, Math.round(spec.weight)));
    for (let i = 0; i < count; i += 1) {
      pool.push(spec);
    }
  }
  if (pool.length === 0) return [];

  const total = Math.round(clampNumber(config.densityDesktop, 4, 32, 20));
  const mobileCount = Math.round(clampNumber(config.densityMobile, 2, 12, 8));
  const out: GeneratedParticleInstance[] = [];

  for (let i = 0; i < total; i += 1) {
    const spec = pool[Math.floor(rng() * pool.length)];
    const bandWidth = 94 / total;
    const leftPct = Number((3 + i * bandWidth + (rng() - 0.5) * bandWidth * 0.7).toFixed(2));
    const topPct = Number((8 + rng() * 82).toFixed(2));
    const size = Math.round(spec.minSize + rng() * (spec.maxSize - spec.minSize));
    const durationSec = Number(
      (
        config.speedSecondsMin +
        rng() * (config.speedSecondsMax - config.speedSecondsMin)
      ).toFixed(2),
    );
    const delaySec = Number((-rng() * durationSec).toFixed(2));
    const driftDirection = rng() < 0.5 ? -1 : 1;
    const driftPx = Math.round(driftDirection * (0.45 + rng() * 0.55) * config.driftPx);
    const rotationDeg = Math.round((rng() - 0.5) * 40);
    const opacityFactor = Number((0.68 + rng() * 0.32).toFixed(2));

    out.push({
      id: `${seed}-${i}`,
      shape: spec.shape,
      customSvg: spec.customSvg,
      colorLight: spec.colorLight,
      colorDark: spec.colorDark,
      leftPct: Math.min(97, Math.max(2, leftPct)),
      topPct,
      size,
      opacityFactor,
      durationSec,
      delaySec,
      driftPx,
      rotationDeg,
      hideOnMobile: i >= mobileCount,
    });
  }

  return out;
}

export function selectActiveEvent<T extends SchedulableSeasonalEvent>(
  events: T[],
  pinnedEventId: string | null | undefined,
  now: Date = new Date(),
): T | null {
  if (pinnedEventId) {
    const pinned = events.find((e) => e.id === pinnedEventId && Boolean(e.activeRevisionId));
    if (pinned) return pinned;
  }

  const nowMs = now.getTime();
  const candidates = events
    .filter((e) => {
      if (!e.isEnabled || !e.activeRevisionId) return false;
      const startMs = new Date(e.startsAt).getTime();
      const endMs = new Date(e.endsAt).getTime();
      return Number.isFinite(startMs) && Number.isFinite(endMs) && startMs <= nowMs && nowMs < endMs;
    })
    .sort((a, b) => new Date(b.startsAt).getTime() - new Date(a.startsAt).getTime());

  return candidates[0] ?? null;
}

export function selectEventsNeedingPreparation<T extends SchedulableSeasonalEvent>(
  events: T[],
  now: Date = new Date(),
  maxRetries: number = 3,
): T[] {
  const nowMs = now.getTime();
  const dayMs = 24 * 60 * 60 * 1000;

  return events
    .filter((e) => {
      if (!e.isEnabled || !e.autoGenerate || e.activeRevisionId) return false;
      if (e.retryCount >= maxRetries) return false;
      const startMs = new Date(e.startsAt).getTime();
      const endMs = new Date(e.endsAt).getTime();
      if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || nowMs >= endMs) return false;
      const prepWindowStartMs = startMs - Math.max(0, e.leadDays) * dayMs;
      return nowMs >= prepWindowStartMs;
    })
    .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime());
}

export function isCachedSeasonalPayloadFresh(
  cached: ActiveSeasonalPayload,
  now: Date = new Date(),
): boolean {
  const nowMs = now.getTime();
  if (cached.active) {
    if (cached.isPinned === true) return true;
    if (!cached.endsAt) return true;
    const endMs = new Date(cached.endsAt).getTime();
    return Number.isFinite(endMs) && endMs > nowMs;
  }

  if (!cached.nextStartsAt) return true;
  const nextMs = new Date(cached.nextStartsAt).getTime();
  return Number.isFinite(nextMs) && nextMs > nowMs;
}

export function computeSeasonalCacheTtlSeconds(
  payload: ActiveSeasonalPayload,
  now: Date = new Date(),
  maxTtlSeconds: number = 900,
): number {
  const nowMs = now.getTime();
  const safeMax = Math.max(5, Math.floor(maxTtlSeconds));

  if (payload.active && !payload.isPinned && payload.endsAt) {
    const endMs = new Date(payload.endsAt).getTime();
    if (Number.isFinite(endMs)) {
      const remaining = Math.ceil((endMs - nowMs) / 1000);
      return Math.min(safeMax, Math.max(5, remaining));
    }
  }

  if (!payload.active && payload.nextStartsAt) {
    const nextMs = new Date(payload.nextStartsAt).getTime();
    if (Number.isFinite(nextMs)) {
      const remaining = Math.ceil((nextMs - nowMs) / 1000);
      return Math.min(safeMax, Math.max(5, remaining));
    }
  }

  return safeMax;
}


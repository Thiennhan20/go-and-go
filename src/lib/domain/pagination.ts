export interface TimeIdCursor {
  ts: string;
  id: string;
}

const ISO_TS_RE = /^\d{4}-\d{2}-\d{2}T[\d:.+-]+Z?$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function utf8ToBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToUtf8(b64url: string): string | null {
  try {
    const padded =
      b64url.replace(/-/g, "+").replace(/_/g, "/") +
      "=".repeat((4 - (b64url.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

export function encodeTimeIdCursor(ts: string, id: string): string {
  return utf8ToBase64Url(JSON.stringify({ ts, id }));
}

export function decodeTimeIdCursor(raw?: string | null): TimeIdCursor | null {
  if (!raw || typeof raw !== "string") return null;
  const decoded = base64UrlToUtf8(raw.trim());
  if (!decoded) return null;
  try {
    const parsed = JSON.parse(decoded) as { ts?: unknown; id?: unknown };
    if (
      typeof parsed?.ts !== "string" ||
      typeof parsed?.id !== "string" ||
      !ISO_TS_RE.test(parsed.ts) ||
      !UUID_RE.test(parsed.id)
    ) {
      return null;
    }
    return { ts: parsed.ts, id: parsed.id };
  } catch {
    return null;
  }
}

export function clampPageLimit(
  raw: string | number | null | undefined,
  fallback: number,
  max: number,
): number {
  const num =
    typeof raw === "number"
      ? raw
      : typeof raw === "string" && raw.trim()
        ? Number(raw)
        : Number.NaN;
  if (!Number.isFinite(num) || num < 1) return fallback;
  return Math.min(max, Math.max(1, Math.round(num)));
}

export function sanitizeSearchToken(q: string): string {
  return q
    .trim()
    .replace(/[,()%\\"]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

export function buildKeysetCursorFilter(cursor: TimeIdCursor): string {
  return `created_at.lt."${cursor.ts}",and(created_at.eq."${cursor.ts}",id.lt."${cursor.id}")`;
}


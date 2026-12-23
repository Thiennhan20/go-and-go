const HEX_6_RE = /^#([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})$/;
const HEX_3_RE = /^#([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])$/;

function channelToLinear(value: number): number {
  const s = value / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

/**
 * Picks high-contrast foreground text (`#171311` or `#FFFFFF`) for dynamic hex pill backgrounds.
 */
export function getReadableTextOnHex(hex: string | null | undefined): "#171311" | "#FFFFFF" {
  if (!hex) return "#FFFFFF";
  const trimmed = hex.trim();
  let r: number;
  let g: number;
  let b: number;

  const m6 = HEX_6_RE.exec(trimmed);
  if (m6) {
    r = parseInt(m6[1], 16);
    g = parseInt(m6[2], 16);
    b = parseInt(m6[3], 16);
  } else {
    const m3 = HEX_3_RE.exec(trimmed);
    if (!m3) return "#FFFFFF";
    r = parseInt(m3[1] + m3[1], 16);
    g = parseInt(m3[2] + m3[2], 16);
    b = parseInt(m3[3] + m3[3], 16);
  }

  const luminance =
    0.2126 * channelToLinear(r) +
    0.7152 * channelToLinear(g) +
    0.0722 * channelToLinear(b);

  return luminance > 0.36 ? "#171311" : "#FFFFFF";
}


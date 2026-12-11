export const VIETNAM_TIME_ZONE = "Asia/Ho_Chi_Minh";

/**
 * Trả về ngày hiện tại theo múi giờ Việt Nam (Asia/Ho_Chi_Minh) dạng YYYY-MM-DD.
 */
export function getVietnamDateString(now: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: VIETNAM_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return formatter.format(now);
}

/**
 * Cộng/trừ ngày trên chuỗi YYYY-MM-DD mà không bị lệch múi giờ.
 */
export function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const utc = Date.UTC(y, m - 1, d + deltaDays);
  const dt = new Date(utc);
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

const WEEKDAY_VI = [
  "Chủ Nhật",
  "Thứ Hai",
  "Thứ Ba",
  "Thứ Tư",
  "Thứ Năm",
  "Thứ Sáu",
  "Thứ Bảy",
];

/**
 * Định dạng hiển thị sổ hẹn: "Thứ Sáu, 11/12/2026"
 */
export function formatVietnamDateLabel(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 5, 0, 0));
  const weekday = WEEKDAY_VI[dt.getUTCDay()];
  const dd = String(d).padStart(2, "0");
  const mm = String(m).padStart(2, "0");
  return `${weekday}, ${dd}/${mm}/${y}`;
}

export function formatVietnamShortDate(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  return `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${y}`;
}

export function formatVietnamTime(isoTimestamp: string): string {
  const dt = new Date(isoTimestamp);
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: VIETNAM_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
  }).format(dt);
}

export function daysBetweenIsoDates(olderIso: string, newerIso: string): number {
  const [oy, om, od] = olderIso.split("-").map(Number);
  const [ny, nm, nd] = newerIso.split("-").map(Number);
  const olderUtc = Date.UTC(oy, om - 1, od);
  const newerUtc = Date.UTC(ny, nm - 1, nd);
  return Math.round((newerUtc - olderUtc) / (24 * 60 * 60 * 1000));
}

export function formatLastVisitedLabel(
  lastVisitedDate: string | null,
  referenceDate: string,
): string {
  if (!lastVisitedDate) {
    return "Chưa từng ghé";
  }
  const diff = daysBetweenIsoDates(lastVisitedDate, referenceDate);
  if (diff <= 0) {
    return "Ghé hôm nay";
  }
  if (diff === 1) {
    return "Ghé hôm qua";
  }
  return `Ghé ${diff} ngày trước (${formatVietnamShortDate(lastVisitedDate)})`;
}

export function isPollDateStale(pollDate: string, now: Date = new Date()): boolean {
  return pollDate < getVietnamDateString(now);
}


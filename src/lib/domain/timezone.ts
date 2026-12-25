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

export function formatVietnamTime(isoTimestamp: string): string {
  const dt = new Date(isoTimestamp);
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: VIETNAM_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
  }).format(dt);
}


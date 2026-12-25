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

/**
 * Định dạng thời gian thông minh theo múi giờ Việt Nam cho phòng kéo dài nhiều ngày:
 * - Cùng ngày: "14:25"
 * - Hôm qua: "Hôm qua · 14:25"
 * - Khác năm: "24/12/2025 · 14:25"
 * - Ngày khác cùng năm: "24/12 · 14:25"
 */
export function formatVietnamSmartTimestamp(
  isoTimestamp: string,
  referenceNow: Date = new Date(),
): string {
  const target = new Date(isoTimestamp);
  if (Number.isNaN(target.getTime())) return "";

  const timeText = formatVietnamTime(isoTimestamp);
  const targetDateStr = getVietnamDateString(target);
  const todayStr = getVietnamDateString(referenceNow);

  if (targetDateStr === todayStr) {
    return timeText;
  }

  const yesterdayDate = new Date(referenceNow.getTime() - 24 * 60 * 60 * 1000);
  if (targetDateStr === getVietnamDateString(yesterdayDate)) {
    return `Hôm qua · ${timeText}`;
  }

  const [ty, tm, td] = targetDateStr.split("-");
  const [ry] = todayStr.split("-");
  if (ty !== ry) {
    return `${td}/${tm}/${ty} · ${timeText}`;
  }
  return `${td}/${tm} · ${timeText}`;
}


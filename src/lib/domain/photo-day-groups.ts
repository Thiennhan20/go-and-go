// Module thuần (không runtime relative import) để `node --test` import trực tiếp không lỗi ESM.
const VIETNAM_TIME_ZONE = "Asia/Ho_Chi_Minh";

const WEEKDAY_VI = [
  "Chủ Nhật",
  "Thứ Hai",
  "Thứ Ba",
  "Thứ Tư",
  "Thứ Năm",
  "Thứ Sáu",
  "Thứ Bảy",
];

function getVietnamDayKey(dt: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: VIETNAM_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(dt);
}

function getVietnamWeekdayLabel(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 5, 0, 0));
  return WEEKDAY_VI[dt.getUTCDay()] ?? "";
}

export interface DayGroup<T> {
  dateKey: string;
  title: string;
  subtitle: string | null;
  items: T[];
}

/**
 * Nhóm danh sách ảnh/video theo ngày theo múi giờ Việt Nam (Asia/Ho_Chi_Minh),
 * giữ nguyên thứ tự gốc trong từng ngày và thứ tự các ngày xuất hiện.
 */
export function groupItemsByVietnamDay<T extends { createdAt: string }>(
  items: T[],
  referenceNow: Date = new Date(),
): DayGroup<T>[] {
  if (!items || items.length === 0) return [];

  const todayKey = getVietnamDayKey(referenceNow);
  const yesterdayKey = getVietnamDayKey(new Date(referenceNow.getTime() - 24 * 60 * 60 * 1000));
  const [todayYear] = todayKey.split("-");

  const groups: DayGroup<T>[] = [];
  const byKey = new Map<string, DayGroup<T>>();

  for (const item of items) {
    const dt = new Date(item.createdAt);
    const dateKey = Number.isNaN(dt.getTime()) ? "unknown" : getVietnamDayKey(dt);
    let existing = byKey.get(dateKey);

    if (!existing) {
      let title = "Trước đó";
      let subtitle: string | null = null;
      if (dateKey !== "unknown") {
        const [y, m, d] = dateKey.split("-");
        if (dateKey === todayKey) {
          title = "Hôm nay";
          subtitle = `${d}/${m}`;
        } else if (dateKey === yesterdayKey) {
          title = "Hôm qua";
          subtitle = `${d}/${m}`;
        } else if (y === todayYear) {
          title = `${getVietnamWeekdayLabel(dateKey)}, ${d}/${m}`;
        } else {
          title = `${d}/${m}/${y}`;
        }
      }
      existing = { dateKey, title, subtitle, items: [] };
      byKey.set(dateKey, existing);
      groups.push(existing);
    }

    existing.items.push(item);
  }

  return groups;
}


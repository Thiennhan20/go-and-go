export function buildDefaultRoomName(
  displayName?: string | null,
  now: Date = new Date(),
): string {
  const cleaned = (displayName ?? "").trim().replace(/\s+/g, " ");
  if (cleaned) {
    return `Phòng của ${cleaned}`.slice(0, 80);
  }

  const parts = new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
  }).formatToParts(now);
  const day = parts.find((p) => p.type === "day")?.value ?? "";
  const month = parts.find((p) => p.type === "month")?.value ?? "";
  return day && month ? `Phòng ${day}/${month}` : "Phòng mới";
}

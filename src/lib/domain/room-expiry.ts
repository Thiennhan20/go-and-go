export function isRoomExpired(expiresAt: string, now: Date = new Date()): boolean {
  return new Date(expiresAt).getTime() <= now.getTime();
}

export function formatRemaining24h(
  expiresAt: string,
  now: Date = new Date(),
): { expired: boolean; label: string } {
  const diffMs = new Date(expiresAt).getTime() - now.getTime();
  if (diffMs <= 0) {
    return { expired: true, label: "Đã hết 24h" };
  }
  const totalMinutes = Math.floor(diffMs / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours <= 0) {
    return { expired: false, label: `Còn ${Math.max(1, minutes)} phút` };
  }
  if (minutes === 0) {
    return { expired: false, label: `Còn ${hours} giờ` };
  }
  return { expired: false, label: `Còn ${hours}g ${minutes}p` };
}


import { after } from "next/server";

/**
 * Chạy tác vụ phụ trợ ở nền sau khi phản hồi request xong (Cloudflare Workers waitUntil qua Next `after`),
 * fallback an toàn sang promise chạy nền nếu gọi ngoài phạm vi request.
 */
export function runInBackground(task: () => Promise<unknown>): void {
  const safeTask = async () => {
    try {
      await task();
    } catch {
      // Bỏ qua lỗi nền (ví dụ cache write) để không ảnh hưởng request chính
    }
  };

  try {
    after(safeTask);
  } catch {
    void safeTask();
  }
}


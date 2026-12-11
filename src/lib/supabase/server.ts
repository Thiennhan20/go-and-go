import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { cookies, headers } from "next/headers";
import { hardenAuthCookieOptions } from "./cookies";

export async function createSupabaseServerClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    throw new Error("Thiếu cấu hình Supabase.");
  }

  const [cookieStore, headerStore] = await Promise.all([cookies(), headers()]);

  return createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(
        cookiesToSet: Array<{ name: string; value: string; options: CookieOptions }>,
      ) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(
              name,
              value,
              hardenAuthCookieOptions(options, { headers: headerStore }),
            ),
          );
        } catch {
          // Được gọi từ Server Component chỉ đọc; middleware sẽ làm mới phiên khi cần
        }
      },
    },
  });
}

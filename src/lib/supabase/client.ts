import { createClient } from "@supabase/supabase-js";

/**
 * Browser client chỉ phục vụ lắng nghe Supabase Realtime (nhận access_token ngắn hạn trong RAM
 * qua /api/auth/realtime-token). Tuyệt đối không lưu session hay refresh_token ở localStorage/cookie JS.
 */
export function createSupabaseBrowserClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    throw new Error("Thiếu cấu hình NEXT_PUBLIC_SUPABASE_URL hoặc NEXT_PUBLIC_SUPABASE_ANON_KEY.");
  }

  return createClient(url, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

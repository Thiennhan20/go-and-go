# Lộ trình nâng cấp & vận hành — Đi Đâu Đây (`thiennhan.cv`)

> Ghi chú theo dõi tiến độ tích hợp hạ tầng cho **Đi Đâu Đây** (`d:\Cursor\go-and-go`).  
> Cập nhật đối chiếu theo mã nguồn thực tế ngày: **13/12/2026**.

---

## Giai đoạn 1 — Làm trước: Nâng tầm uy tín & chống spam mail

**Trạng thái tổng quan:** Đã hoàn thiện & triển khai Giai đoạn 1 (`1.1` xong + `1.2` Turnstile đã code & gắn key Cloudflare)

### 1.1. Gửi mail thương hiệu riêng cho Supabase Auth (`Brevo`) — ✅ ĐÃ XONG
- [x] Xác thực tên miền `thiennhan.cv` trên Brevo + Cloudflare DNS (`TXT` Brevo code, `CNAME` `brevo1._domainkey` / `brevo2._domainkey` DNS only, `TXT` `_dmarc`).
- [x] Bật Custom SMTP trong Supabase (`smtp-relay.brevo.com:587`), gửi bằng **`Đi Đâu Đây <go-and-go@thiennhan.cv>`**.
- [x] Thiết kế bộ **13 mẫu Email HTML Sáng / Tối** trong [supabase/email-templates/](../supabase/email-templates/README.md) (sinh từ [scripts/build-email-templates.mjs](../scripts/build-email-templates.mjs)), dùng `token_hash` giữ nguyên `next` ([src/app/auth/callback/route.ts](../src/app/auth/callback/route.ts)) chống lỗi `pkce_mismatch` trên iOS.
- [x] Bật **Cloudflare Email Routing** (`go-and-go@thiennhan.cv` → Gmail cá nhân) + gắn logo **Đi Đâu Đây** cho Google Account người gửi để hiển thị avatar trong Gmail Inbox *(đợi 24–72h Google cập nhật cache)*.
- [x] Tách riêng tài khoản **Google OAuth** khỏi tài khoản **Email** ([0005_separate_google_auth.sql](../supabase/migrations/0005_separate_google_auth.sql), [src/lib/google/oauth.ts](../src/lib/google/oauth.ts)) + tự lấy Avatar Google sạch về R2 + auto-login khi bấm *"Tôi đã xác nhận email"* chéo trình duyệt.
- [ ] **Checklist vận hành cuối trên Dashboard (bạn tự kiểm tra):** đảm bảo đã dán đủ HTML mới vào Supabase `Templates`, đã chạy `0005_separate_google_auth.sql`, và nạp 3 biến Google/Service Role lên Cloudflare Secrets.

### 1.2. Cloudflare Turnstile (Chống bot & chống spam mail) — ✅ ĐÃ HOÀN THIỆN & GẮN KEY
- [x] Viết widget [TurnstileWidget.tsx](../src/components/auth/TurnstileWidget.tsx) tự đồng bộ **Sáng / Tối** (`data-theme`), tiếng Việt, fallback runtime `siteKey`.
- [x] Bảo vệ 4 endpoint gửi email (`/api/auth/register`, `/api/auth/forgot-password`, `/api/auth/resend-verification`, `/api/auth/request-otp`) qua [src/lib/security/turnstile.ts](../src/lib/security/turnstile.ts) + [useAuthFlow.ts](../src/components/auth/useAuthFlow.ts) / [AuthFormFlow.tsx](../src/components/auth/AuthFormFlow.tsx).
- [x] **Thao tác trên Cloudflare Dashboard:** Đã tạo Turnstile Widget (Free, chế độ *Managed*) cho `thiennhan.cv` và nạp `NEXT_PUBLIC_TURNSTILE_SITE_KEY` + `TURNSTILE_SECRET_KEY` lên Cloudflare Workers (`go-and-go`). *(Tùy chọn bổ sung thêm 2 key vào `.env.local` nếu muốn test Turnstile khi chạy `npm run dev` dưới máy local.)*

---

## Giai đoạn 2 — Làm tiếp theo khi mở rộng user: Rate limit phân tán, Cache & Giám sát

**Trạng thái tổng quan:** Đã hoàn thiện code Giai đoạn 2 (`2.1` Upstash Redis đã chạy thật; `2.2` UptimeRobot & PostHog đã xong code, chờ cấu hình monitor & key)

### 2.1. Upstash Redis (Rate limit toàn cầu + Cache) — ✅ ĐÃ XONG & CHẠY THẬT
- *Kiểm tra code hiện tại:* Đã cài `@upstash/redis` ([src/lib/redis/client.ts](../src/lib/redis/client.ts), [src/lib/redis/app-cache.ts](../src/lib/redis/app-cache.ts)) và nâng cấp [src/lib/domain/rate-limit.ts](../src/lib/domain/rate-limit.ts) dùng Lua sliding window toàn cầu (tự fallback về RAM khi chưa gắn key).
- [x] Cài `@upstash/redis` (`@upstash/redis/cloudflare` chạy chuẩn Node.js & Cloudflare Workers, timeout `1200ms`).
- [x] Nâng cấp `checkSlidingRateLimit` dùng Upstash Redis cho toàn bộ 12 API route nhạy cảm (`/api/auth/*`, `/api/places/search`, bình luận, thả tim).
- [x] Thêm cache Redis an toàn theo quyền riêng tư cho sảnh phòng ([listLobbyRooms](../src/lib/data/supabase/rooms.ts)), feed ảnh theo user ([listPublicPhotoFeed](../src/lib/data/supabase/rooms.ts)) và chi tiết Google Places ([getPlaceDetailsBatch](../src/lib/google/places-server.ts)), tự xóa/tăng version cache khi có thay đổi.
- [x] **Thao tác trên Upstash & Cloudflare:** Đã tạo Redis Database trên Upstash (`suitable-condor-199370.upstash.io`), nạp `UPSTASH_REDIS_REST_URL` (đồng bộ vào [wrangler.jsonc](../wrangler.jsonc)) + `UPSTASH_REDIS_REST_TOKEN` (Secret) trên Cloudflare Workers (`go-and-go`) và đã kiểm thử chạy thật trên `thiennhan.cv`.

### 2.2. UptimeRobot & PostHog (Giám sát & Đo lường hành vi) — ✅ ĐÃ XONG CODE, CHỜ CẤU HÌNH
- *Đã có trong code:*
  - Tạo endpoint kiểm tra sức khỏe [src/app/api/health/route.ts](../src/app/api/health/route.ts) (`GET /api/health`, `no-store`) kiểm tra đồng thời app, Supabase Postgres và Upstash Redis `PING`.
  - Cài `posthog-js` (`posthog-js/no-external`), tạo [src/lib/analytics/client.ts](../src/lib/analytics/client.ts) + [PostHogProvider.tsx](../src/components/analytics/PostHogProvider.tsx) (nạp bất đồng bộ sau hydration, tự che invite token và query nhạy cảm, chỉ `identify` theo `userId` ẩn danh, không gửi email/tên/mật khẩu) và gắn 14 sự kiện luồng chính (Auth, tạo/vào phòng, mở/đề xuất/bình chọn/chốt phiên, đăng/thả tim ảnh, bình luận).
- [ ] **UptimeRobot (Free):** Thiết lập monitor HTTP(s) ping 5 phút/lần vào `https://thiennhan.cv/api/health` (kiểm tra `200 OK` hoặc từ khóa `"ok":true`, nhận cảnh báo Email/Telegram khi sự cố).
- [ ] **PostHog (Free tier):** Tạo Project trên PostHog → nạp `NEXT_PUBLIC_POSTHOG_KEY` (Build & Runtime) và `NEXT_PUBLIC_POSTHOG_HOST` lên Cloudflare Workers (`go-and-go`) để bắt đầu ghi nhận số liệu thực tế.

---

## Giai đoạn 3 — Khi cần tìm quán bản đồ & tối ưu chi phí R2

**Trạng thái tổng quan:** Đang làm dở phần nền (`Places` có code nền cần gắn key + Redis cache; `Cron dọn ảnh R2` chưa làm)

### 3.1. Bật Google Places (Kẹp giới hạn quota + Redis cache) — 🔧 ĐÃ CÓ CODE NỀN, CHƯA BẬT PRODUCTION
- *Đã có trong code:*
  - [src/lib/google/places-server.ts](../src/lib/google/places-server.ts): Đã giới hạn `SEARCH_FIELD_MASK` / `DETAILS_FIELD_MASK` tối giản để giảm cước Places API, có sẵn cache RAM 10 phút cho `details` (`CACHE_TTL_MS`), và phân loại lỗi `quota_exceeded`.
  - [src/app/api/places/search/route.ts](../src/app/api/places/search/route.ts): Đã kẹp giới hạn `15` lượt/phút theo `userId` và `40` lượt/phút theo `groupId`.
- *Còn cần làm khi bật chính thức:*
  - [ ] Tạo & giới hạn API Key (`GOOGLE_PLACES_API_KEY`, `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`) trên Google Cloud + **đặt trần quota cứng theo ngày (Daily Quota Cap)** trên Google Cloud Billing để tuyệt đối không phát sinh chi phí ngoài ý muốn.
  - [ ] Nối **Upstash Redis cache** (từ Giai đoạn 2) cho kết quả tìm kiếm Nearby/Text theo tọa độ làm tròn + bán kính + từ khóa (cache 15–60 phút) và `place details` (cache vài giờ/ngày) để hạn chế tối đa lượt gọi Google API.

### 3.2. Cron dọn ảnh R2 cũ / ảnh mồ côi — ⏳ CHƯA LÀM
- *Kiểm tra code hiện tại:* Đã có xóa ngay lập tức khi user đổi/xóa avatar hoặc xóa bài đăng (`deleteObjectFromR2` trong [src/lib/storage/r2.ts](../src/lib/storage/r2.ts)), nhưng **chưa có tác vụ tự động định kỳ** dọn ảnh của các phòng đã hết hạn 24h hoặc ảnh upload lỗi/mồ côi trên R2 (`posts/`, `thumbs/`, `covers/`).
- [ ] Chốt chính sách giữ ảnh sau 24h (ví dụ: giữ 7 ngày / 30 ngày cho tab *Ảnh vui chơi* & lịch sử, hay xóa ngay sau N ngày).
- [ ] Chọn 1 trong 2 cách triển khai:
  - **Cách nhanh gọn (0 code):** Bật **R2 Object Lifecycle Rules** trên Cloudflare Dashboard tự động xóa object quá `N` ngày theo prefix (`posts/`, `thumbs/`, `covers/`).
  - **Cách chủ động theo DB:** Bổ sung Cloudflare Cron Trigger (`[triggers] crons` trong [wrangler.jsonc](../wrangler.jsonc)) chạy định kỳ hàng ngày để xóa đúng ảnh thuộc các phòng đã quá hạn hoặc object mồ côi không có trong Postgres.


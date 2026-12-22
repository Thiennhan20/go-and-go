# Lộ trình nâng cấp & vận hành — Đi Đâu Đây (`thiennhan.cv`)

> Ghi chú theo dõi tiến độ tích hợp hạ tầng cho **Đi Đâu Đây** (`d:\Cursor\go-and-go`).  
> Cập nhật đối chiếu theo mã nguồn thực tế ngày: **21/12/2026**.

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

**Trạng thái tổng quan:** ✅ ĐÃ HOÀN THIỆN & CHẠY THẬT (`2/2` hạng mục: Upstash Redis + UptimeRobot & PostHog đều đã vận hành trên `thiennhan.cv`)

### 2.1. Upstash Redis (Rate limit toàn cầu + Cache) — ✅ ĐÃ XONG & CHẠY THẬT
- *Kiểm tra code hiện tại:* Đã cài `@upstash/redis` ([src/lib/redis/client.ts](../src/lib/redis/client.ts), [src/lib/redis/app-cache.ts](../src/lib/redis/app-cache.ts)) và nâng cấp [src/lib/domain/rate-limit.ts](../src/lib/domain/rate-limit.ts) dùng Lua sliding window toàn cầu (tự fallback về RAM khi chưa gắn key).
- [x] Cài `@upstash/redis` (`@upstash/redis/cloudflare` chạy chuẩn Node.js & Cloudflare Workers, timeout `1200ms`).
- [x] Nâng cấp `checkSlidingRateLimit` dùng Upstash Redis cho toàn bộ các API route nhạy cảm (`/api/auth/*`, tạo/vào phòng, bình chọn, upload, bình luận, thả tim).
- [x] Thêm cache Redis an toàn theo quyền riêng tư cho sảnh phòng ([listLobbyRooms](../src/lib/data/supabase/rooms.ts)), feed ảnh theo user ([listPublicPhotoFeed](../src/lib/data/supabase/rooms.ts)) và định vị Nominatim ([geocoding-server.ts](../src/lib/location/geocoding-server.ts)), tự xóa/tăng version cache khi có thay đổi.
- [x] **Thao tác trên Upstash & Cloudflare:** Đã tạo Redis Database trên Upstash (`suitable-condor-199370.upstash.io`), nạp `UPSTASH_REDIS_REST_URL` (đồng bộ vào [wrangler.jsonc](../wrangler.jsonc)) + `UPSTASH_REDIS_REST_TOKEN` (Secret) trên Cloudflare Workers (`go-and-go`) và đã kiểm thử chạy thật trên `thiennhan.cv`.

### 2.2. UptimeRobot & PostHog (Giám sát & Đo lường hành vi) — ✅ ĐÃ XONG & CHẠY THẬT
- *Đã có trong code & chạy thật trên `thiennhan.cv`:*
  - Tạo endpoint kiểm tra sức khỏe [src/app/api/health/route.ts](../src/app/api/health/route.ts) (`GET /api/health`, `no-store`) kiểm tra đồng thời app, Supabase Postgres và Upstash Redis `PING` — đã verify trả `200 OK` (`{"ok":true,"checks":{"app":"ok","supabase":"ok","redis":"ok"}}`).
  - Cài `posthog-js` (`posthog-js/no-external`), tạo [src/lib/analytics/client.ts](../src/lib/analytics/client.ts) + [PostHogProvider.tsx](../src/components/analytics/PostHogProvider.tsx) (nạp bất đồng bộ sau hydration, tự che invite token và query nhạy cảm, chỉ `identify` theo `userId` ẩn danh, không gửi email/tên/mật khẩu) và gắn 14 sự kiện luồng chính (Auth, tạo/vào phòng, mở/đề xuất/bình chọn/chốt phiên, đăng/thả tim ảnh, bình luận).
- [x] **PostHog (Free tier):** Đã tạo Project trên PostHog US, nạp `NEXT_PUBLIC_POSTHOG_KEY` (`phc_...`) + `NEXT_PUBLIC_POSTHOG_HOST` lên Cloudflare Workers và xác nhận bundle thật trên `thiennhan.cv` đã nhận đủ cấu hình.
- [x] **UptimeRobot (Free):** Đã thiết lập monitor HTTP(s) ping 5 phút/lần vào `https://thiennhan.cv/api/health` (kiểm tra `200 OK` / `"ok":true` để nhận cảnh báo khi web hoặc DB gặp sự cố).

---

## Giai đoạn 3 — Bản đồ OpenStreetMap & tối ưu chi phí R2

**Trạng thái tổng quan:** ✅ ĐÃ HOÀN THIỆN Giai đoạn 3 (`OpenStreetMap + Leaflet + Nominatim` miễn phí 100%, đã dọn code thừa và giữ nguyên chính sách lưu ảnh vĩnh viễn theo phòng trên R2).

### 3.1. Bản đồ & định vị OpenStreetMap + Nominatim + QR mời phòng — ✅ ĐÃ HOÀN THIỆN
- [x] Dùng **Leaflet + OpenStreetMap** kết hợp **Nominatim** ([geocoding-server.ts](../src/lib/location/geocoding-server.ts), có Upstash Redis cache 6h–24h + chuẩn hóa địa chỉ tiếng Việt [address-format.ts](../src/lib/domain/address-format.ts)) — miễn phí 100%, không cần API key trả phí.
- [x] Gỡ bỏ toàn bộ code thừa Google Places / `/visited` / poll lịch sử cũ, bổ sung **Mã QR mời phòng** ([QrCodeModal.tsx](../src/components/ui/QrCodeModal.tsx)), **Realtime Presence** (`onlineCount`), avatar người bình chọn và bộ unit test (`npm test`).

### 3.2. Chính sách lưu & dọn ảnh trên Cloudflare R2 — ✅ ĐÃ CHỐT (GIỮ ẢNH VĨNH VIỄN)
- [x] **Giữ ảnh kỷ niệm vĩnh viễn theo phòng (không bật R2 Lifecycle Rule 30 ngày):** phòng hết hạn 24h vẫn còn bản ghi trong Postgres để xem ở tab **Ảnh vui chơi** (`/feed`) và **Phòng của tôi** (`/my-rooms`), nên giữ object trên R2 giúp không bị vỡ ảnh cũ.
- [x] **Tự động xóa R2 ngay khi người dùng thao tác:** đổi/gỡ avatar ([auth.ts](../src/lib/data/supabase/auth.ts)), xóa bài đăng ([social-photos.ts](../src/lib/data/supabase/social-photos.ts)), chủ phòng xóa phòng ([rooms.ts](../src/lib/data/supabase/rooms.ts)), hoặc rollback khi upload/lỗi DB đều đã gọi `deleteObjectFromR2`.
- [ ] **Về lâu dài (tùy chọn khi dung lượng bucket tiệm cận 8–10 GB):** viết script rà soát và xóa file mồ côi trên R2 không còn bản ghi tham chiếu trong Postgres để tối ưu hạn mức 10 GB miễn phí.

---

## Giai đoạn 4 — Khu vực quản trị Dual-Key & Hiệu ứng mùa lễ AI

**Trạng thái tổng quan:** Đã hoàn thiện trong mã nguồn (`4.1` đã deploy live; `4.2` đang hoàn thiện cục bộ trước khi nạp secret & push Production)

### 4.1. Admin Console bảo vệ 2 lớp (Dual-Key) — ✅ ĐÃ DEPLOY LIVE
- [x] Bảng `public.admin_users`, nhật ký bất biến `public.admin_audit_logs`, trigger bảo vệ cột `public.profiles` ([0015_admin_security_and_profiles_hardening.sql](../supabase/migrations/0015_admin_security_and_profiles_hardening.sql)).
- [x] Xác thực kép `ADMIN_USER_IDS` + `admin_users` ([admin-allowlist.ts](../src/lib/security/admin-allowlist.ts), [admin-auth.ts](../src/lib/security/admin-auth.ts)), che hoàn toàn trang `/admin` (trả `404` & ẩn metadata khi chưa xác thực).
- [x] Trang Tổng quan (`/admin`), Quản lý phòng (`/admin/rooms`), Nhật ký (`/admin/audit` có bộ lọc hành động) và bộ unit test `tests/admin-security.test.mjs`.

### 4.2. Seasonal AI Studio (Gemini + Cloudflare Workers AI Flux) — 🧪 ĐANG TEST LOCAL
- [x] Bảng `seasonal_settings`, `seasonal_events`, `seasonal_revisions`, `seasonal_chat_messages` khóa RLS `service_role` + seed sẵn 14 dịp lễ Việt Nam & Quốc tế 2026–2028 ([0016_seasonal_ai_studio.sql](../supabase/migrations/0016_seasonal_ai_studio.sql)).
- [x] Tạo hiệu ứng vector SVG an toàn (zero `dangerouslySetInnerHTML`) & chat chỉnh sửa tiếng Việt bằng Gemini (`gemini-3.5-flash-lite`), tạo ảnh banner miễn phí bằng Cloudflare Workers AI (`@cf/black-forest-labs/flux-1-schnell`) qua binding `AI` + upload banner thủ công lên R2.
- [x] Tự động chuyển mùa theo `00:00` giờ Việt Nam, tắt hẳn giữa các dịp lễ, GitHub Actions Cron hằng ngày ([seasonal-cron.yml](../.github/workflows/seasonal-cron.yml)) có `CRON_SECRET` timing-safe + rate limit theo IP, cache Redis TTL động và fallback khi ảnh lỗi.
- [ ] **Checklist trước khi push Production:** đổi mới `GEMINI_API_KEY` (nếu cần), nạp `GEMINI_API_KEY` & `CRON_SECRET` lên Cloudflare Workers Secrets, nạp `CRON_SECRET` lên GitHub Actions Secrets.

---

## Nhật ký quá trình các công đoạn đã hoàn thành (17/12/2026 – 21/12/2026)

| Công đoạn | Commit Git | Kết quả triển khai & kiểm thử thực tế | Trạng thái |
| :--- | :--- | :--- | :--- |
| **Tối ưu ảnh & upload R2** | `7402981` | Nén ảnh trước trên trình duyệt, upload song song thẳng lên R2, tạo thumbnail `640px`. | ✅ Đã deploy |
| **1.1a. Mail Brevo + Template Sáng/Tối + `token_hash`** | `19e5a97` | 13 mẫu email HTML Sáng/Tối gửi từ `Đi Đâu Đây <go-and-go@thiennhan.cv>`, giữ `next` & chống `pkce_mismatch`. | ✅ Đã deploy |
| **1.1b. Tách Google OAuth & Avatar Google** | `212c0a2`, `adc754d` | Tách độc lập tài khoản Email vs Google (dù cùng Gmail), auto-login khi bấm *"Tôi đã xác nhận email"*, tự nhập avatar Google về R2. | ✅ Đã deploy |
| **1.2. Cloudflare Turnstile (chống spam mail)** | `40f4aa8`, `202b637` | Chặn bot ở 4 API gửi mail (`/api/auth/register`, `forgot-password`, `resend-verification`, `request-otp`); giao diện `interaction-only` ẩn gọn 0px khi qua kiểm tra ngầm. Đã test API thật (`400 CAPTCHA_REQUIRED` / `CAPTCHA_FAILED`). | ✅ Đã deploy & test |
| **2.1. Upstash Redis (Rate limit + Cache)** | `d6b9987` | Lua sliding window toàn cầu cho 12 API nhạy cảm + cache an toàn cho `listLobbyRooms`, `listPublicPhotoFeed` và `place details` + đồng bộ `UPSTASH_REDIS_REST_URL` trong [wrangler.jsonc](../wrangler.jsonc). `/api/rooms` giảm từ `503–2718ms` xuống `101–154ms` khi hit cache. | ✅ Đã deploy & test |
| **2.2. `/api/health` (UptimeRobot) & PostHog** | `76b3a70` | Endpoint `GET/HEAD /api/health` trả `200 OK` (`app`, `supabase`, `redis` đều `"ok"`), đã bật monitor ping 5 phút trên UptimeRobot; PostHog nạp bất đồng bộ, che token mời & query nhạy cảm, nhận đủ `phc_...` key & host US trên `thiennhan.cv`. | ✅ Đã xong |
| **3.1. Dọn code thừa + QR + Presence + Unit Tests** | `add3464` | Gỡ 6 file API/Google Places thừa, dọn `searchRadiusM` & `PlaceVisit`, nâng UX `Quản lý` / `/invite` / `/onboarding`, thêm `QrCodeModal` (`uqr`), Realtime Presence (`onlineCount`), avatar người bình chọn, unit test `node:test` và chốt giữ ảnh R2 vĩnh viễn. | ✅ Đã deploy |
| **4.1. Admin Console Dual-Key + Audit Logs** | `043450d`, `63af04c` | Thêm `/admin`, `/admin/rooms`, `/admin/audit`, bảo vệ 2 lớp (`ADMIN_USER_IDS` + `admin_users`), trigger khóa cột `profiles`, test bảo mật. | ✅ Đã deploy |
| **4.2. Seasonal AI Studio (Gemini + Flux)** | *(chưa commit)* | Thêm `/admin/seasonal`, lịch 14 dịp lễ 2026–2028, chat Gemini chỉnh hiệu ứng vector, tạo banner AI miễn phí bằng Cloudflare Flux, upload banner tay, sửa lỗi `Content-Length` R2, siết Cron + cache TTL động + dọn CSS cũ. | 🧪 Đang test local |


# Đi Đâu Đây

Webapp tiếng Việt ưu tiên thiết bị di động giúp bạn bè tạo phòng hẹn 24 giờ, chia sẻ ảnh check-in, vị trí và trò chuyện theo thời gian thực.

- **Stack chính:** Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS 4.
- **Backend & Dữ liệu:** Supabase (PostgreSQL, Auth Email + Google OAuth, Realtime Postgres Changes + Broadcast, RLS).
- **Hạ tầng:** Cloudflare Workers (qua `@opennextjs/cloudflare`), Cloudflare R2 (lưu trữ ảnh private), Upstash Redis (rate limiting + cache có version), Cloudflare Turnstile, PostHog Analytics.
- **AI Seasonal Theme:** Gemini AI (thiết kế SVG & chat chỉnh sửa cho Admin) + Cloudflare Workers AI Flux (ảnh banner tự động), chạy Cron qua GitHub Actions.
- **Giao diện:** Hỗ trợ Dark / Light Mode và hiệu ứng theo mùa lễ tự động theo giờ Việt Nam (`Asia/Ho_Chi_Minh`).

Tên miền triển khai dự kiến: `https://thiennhan.cv`.

---

## 1. Kiến trúc lưu trữ & luồng ảnh Cloudflare R2

Toàn bộ ảnh lưu trong **1 bucket R2 Private** (`aws4fetch`) và chỉ được cấp **Presigned GET URL** sau khi server kiểm tra quyền truy cập:

- **Avatar:** `avatars/avatar_<userId>_<timestamp>.jpg` (cắt vuông tối đa 384×384).
- **Ảnh bìa phòng (Cover):** `covers/<groupId>/cover_<timestamp>.jpg` (bắt buộc khi tạo phòng).
- **Ảnh check-in trong phòng:** `posts/<groupId>/...` và thumbnail `thumbs/<groupId>/...`.
- **Banner mùa lễ (Seasonal AI):** `seasonal/<eventId>/...`.

Luồng upload ảnh & video check-in hỗ trợ **direct-to-R2 presigned PUT** kèm **multipart fallback cho ảnh** (video tối đa **100 MB** bắt buộc lên thẳng R2, tuyệt đối không đẩy qua RAM Worker). Hỗ trợ đa định dạng ảnh (`JPG/JPEG/JFIF`, `PNG`, `WebP`, `AVIF`, `BMP`, `GIF` động & `WebP` động giữ nguyên chuyển động, `HEIC/HEIF` tự chuyển đổi qua `heic-to/csp` lazy-load) và video (`MP4`, `MOV`, `WebM`, `M4V`, `3GP`, `OGG`, `MKV`). Mọi file đều được kiểm tra **magic bytes** thật trên R2 trước khi commit, tải xuống bằng streaming `response-content-disposition`, nén ảnh giới hạn đồng thời trên mobile, bóc EXIF/GPS và dọn upload dang dở qua `pending_photo_uploads` + `r2_cleanup_queue`.

---

## 2. Nghiệp vụ phòng & Soft Delete

### Quy tắc phòng 24 giờ
- Phòng hiển thị trên **Sảnh công khai** trong **24 giờ** kể từ lúc tạo.
- Sau 24 giờ, phòng tự động ẩn khỏi sảnh công khai (**đã đóng sảnh**).
- Thành viên đã tham gia vẫn xem ảnh, đăng ảnh, bình luận và thả tim bình thường.
- Người ngoài vẫn có thể tham gia phòng đã đóng sảnh nếu có **link mời hợp lệ** (mặc định hết hạn sau **1 năm**).
- Phòng **riêng tư** hỗ trợ mật khẩu (PBKDF2 có salt ngẫu nhiên) và link mời.
- Tên phòng không bắt buộc; hệ thống tự sinh tên mặc định nếu để trống.
- Chủ phòng quản lý thông tin phòng (trừ ảnh bìa) và thành viên; Admin có thể chuyển chủ phòng nguyên tử qua `rpc_transfer_room_owner`.

### Soft Delete & Thùng rác (Trash)
- Khi user hoặc admin xóa phòng, ảnh, bình luận hoặc tài khoản, bản ghi được đánh dấu `deleted_at` (**xóa mềm**) và ẩn khỏi toàn bộ người dùng.
- **Phòng đã đóng sảnh** (`expires_at <= now()`) và **phòng đã xóa mềm** (`deleted_at IS NOT NULL`) là 2 trạng thái hoàn toàn khác nhau.
- Khôi phục phòng **không** làm sống lại ảnh/bình luận đã bị xóa riêng từ trước.
- Khôi phục tài khoản kèm phòng chỉ khôi phục những phòng bị xóa cùng tài khoản (`deleted_with_user_id`), không chạm vào phòng đã xóa trước đó; trạng thái khóa tài khoản còn hiệu lực vẫn được bảo toàn.
- Chỉ **Super Admin** mới được xóa vĩnh viễn (`hard delete`) và dọn thùng rác (`purge_trash`, giới hạn 100 phòng/lần xử lý theo batch 50).
- Mọi thao tác xóa vĩnh viễn đều đưa key R2 vào hàng đợi bền vững `r2_cleanup_queue` (có kiểm tra tham chiếu DB trước khi xóa và retry backoff tối đa 24h).

---

## 3. Biến môi trường cần thiết

Sao chép `.env.example` thành `.env.local` (tuyệt đối không commit `.env.local`):

| Nhóm | Biến | Ghi chú |
| :--- | :--- | :--- |
| **App** | `NEXT_PUBLIC_SITE_URL` | `http://localhost:3000` (local) / `https://thiennhan.cv` (prod) |
| **Supabase** | `NEXT_PUBLIC_SUPABASE_URL` | `https://<your-project-ref>.supabase.co` |
| | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public anon/publishable key |
| | `SUPABASE_SERVICE_ROLE_KEY` | Server-only, không bao giờ lộ ra client |
| **Cloudflare R2** | `R2_ACCOUNT_ID` | `<your-cloudflare-account-id>` |
| | `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | Token quyền Object Read & Write cho bucket |
| | `R2_BUCKET_NAME` | Tên bucket private (ví dụ `go-and-go-media`) |
| **Upstash Redis** | `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Rate limit toàn cầu & cache có version (tự fallback nếu thiếu) |
| **Google OAuth** | `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` | Tùy chọn cho `/api/auth/oauth/google` |
| **Turnstile** | `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | Chống spam ở các API gửi email |
| **Admin Dual-Key** | `ADMIN_USER_IDS` | Danh sách UUID được phép (phải khớp đồng thời bảng `public.admin_users`) |
| **Seasonal AI & Cron** | `GEMINI_API_KEY`, `CRON_SECRET` | Gemini AI & token Bearer bảo vệ `/api/cron/seasonal-prepare` |
| **PostHog** | `NEXT_PUBLIC_POSTHOG_KEY`, `NEXT_PUBLIC_POSTHOG_HOST` | Tùy chọn phân tích hành vi ẩn danh |
| **Khác** | `NEXT_PUBLIC_SEASON_THEME` | Ghi đè chủ đề theo mùa khi test |

---

## 4. Thứ tự chạy Database Migrations (Supabase SQL Editor)

Chạy tuần tự từng file trong `supabase/migrations/` (không chỉnh sửa migration đã triển khai):

1. `0001_init_supabase_r2.sql`
2. `0002_room_cover_likes_comments.sql`
3. `0003_fix_rpc_create_group.sql`
4. `0004_photo_thumbnails.sql`
5. `0005_separate_google_auth.sql`
6. `0006_pagination_indexes.sql`
7. `0007_private_room_password_and_rls.sql`
8. `0008_replace_lobby_view_with_rpc.sql`
9. `0009_harden_function_privileges.sql`
10. `0010_rpc_service_role_prepare.sql`
11. `0011_rpc_revoke_client_access.sql`
12. `0012_optimize_fk_and_redundant_indexes.sql`
13. `0013_default_avatar_key.sql`
14. `0014_drop_session_type.sql`
15. `0015_admin_security_and_profiles_hardening.sql`
16. `0016_seasonal_ai_studio.sql`
17. `0017_admin_full_control_and_system_settings.sql`
18. `0018_admin_storage_stats_rpc.sql`
19. `0019_soft_delete_and_trash.sql`
20. `0020_simplify_rooms_and_open_member_interaction.sql`
21. `0021_data_integrity_realtime_and_admin_rpcs.sql` *(bổ sung `deleted_with_user_id`, `pending_photo_uploads`, `r2_cleanup_queue`, ràng buộc 1 chủ phòng + `rpc_transfer_room_owner`, Realtime `REPLICA IDENTITY FULL` + `groups`, 5 index tối ưu, `rpc_admin_dashboard_stats`, `rpc_admin_list_rooms`, `rpc_admin_user_counts`)*
22. `0022_transactional_integrity_invites_and_r2_outbox.sql` *(bổ sung `profiles.hard_deleting_at`, trạng thái `'exhausted'` + `rpc_claim_r2_cleanup_jobs` `SKIP LOCKED`, `rpc_rotate_group_invite`, transactional outbox RPCs)*
23. `0023_media_formats_and_video.sql` *(mới: `lunch_photos.media_type`, `duration_seconds`, nới trần `size_bytes` lên 15 MB ảnh / 100 MB video, thêm `media_type` & `expected_mime_type` trên `pending_photo_uploads`)*
24. `0024_pin_rooms_and_content_reports.sql` *(mới: `group_members.pinned_at` cho ghim phòng yêu thích và bảng `content_reports` cho báo cáo vi phạm gửi sang Kiểm duyệt Admin)*

*(Các bảng lịch sử cũ vẫn được giữ nguyên để không làm mất dữ liệu.)*

---

## 5. Cấu hình hạ tầng bên ngoài

### Cloudflare R2 & CORS
1. Tạo bucket R2 Private (khu vực APAC), tạo API Token quyền **Object Read & Write** chỉ định đúng bucket.
2. Cấu hình **CORS Policy** cho phép trình duyệt upload trực tiếp bằng Presigned PUT từ `http://localhost:3000` và `https://thiennhan.cv`:
   - `AllowedMethods`: `["GET", "PUT", "HEAD"]`
   - `AllowedHeaders`: `["Content-Type", "Content-Length", "Cache-Control"]`
   - `ExposeHeaders`: `["ETag", "Content-Length", "Content-Range", "Accept-Ranges"]` *(cần thiết để trình duyệt tua video mượt bằng HTTP 206 Range)*

### Upstash Redis
- Tạo Redis database trên Upstash, lấy REST URL và Token nạp vào `.env.local` và Cloudflare Worker Secrets.
- Hệ thống dùng envelope versioned cho Lobby/Feed để tránh cache poisoning và stampede; nếu Redis tạm gián đoạn sẽ tự fallback về Supabase.

### Google OAuth, Supabase Auth & Turnstile
- Supabase **Authentication → URL Configuration**: đặt Site URL (`http://localhost:3000` hoặc `https://thiennhan.cv`), Redirect URLs gồm `http://localhost:3000/**` và `https://thiennhan.cv/**`.
- Google Cloud Console: thêm Authorized Redirect URI `https://<your-project-ref>.supabase.co/auth/v1/callback` và bật provider **Google** (hoặc dùng server OAuth qua `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`).
- Cloudflare Turnstile: tạo widget chế độ *Managed* cho domain production và nạp `NEXT_PUBLIC_TURNSTILE_SITE_KEY` + `TURNSTILE_SECRET_KEY`.

### Hệ thống quản trị (Dual-Key)
- Quyền truy cập `/admin` yêu cầu **đồng thời** UUID nằm trong `ADMIN_USER_IDS` (env/secret) **và** bản ghi hợp lệ trong bảng `public.admin_users`.
- Tài khoản chưa xác thực khi truy cập `/admin` nhận **404** ẩn danh.
- Bảng điều khiển gồm: Tổng quan (cache 30s + theo dõi `r2_cleanup_queue`), Quản lý phòng (sort/filter toàn DB), Người dùng (khóa/mở khóa, xóa mềm, khôi phục), Kiểm duyệt, Hiệu ứng lễ AI, Hệ thống (bảo trì & công tắc khẩn cấp), Nhật ký Audit bất biến.

---

## 6. Chạy local & Kiểm thử

```powershell
cd d:\Cursor\go-and-go
Copy-Item .env.example .env.local
# Điền biến môi trường thật vào .env.local
npm install
npm run dev
```

Các lệnh kiểm thử & chất lượng:

```powershell
npm run typecheck    # TypeScript tsc --noEmit
npm run lint         # ESLint
npm test             # Node.js Test Runner (tests/*.test.mjs)
npm run build        # Next.js production build
npm run test:e2e     # Playwright Desktop Chrome + Mobile Pixel 7
```

*(Trên Windows trước khi chạy `npm run cf:build`, nên xóa thư mục `.open-next` và đặt `$env:NODE_ENV='production'`.)*

---

## 7. Triển khai & Rollback (Cloudflare Workers)

### Deploy
1. Chạy đủ migration `0001`→`0024` trên Supabase SQL Editor.
2. Nạp secrets lên Worker: `npx wrangler secret put <TEN_BIEN>`.
3. Đồng bộ `CRON_SECRET` và `SITE_URL` vào **GitHub Actions Secrets** cho `.github/workflows/seasonal-cron.yml`.
4. Kiểm tra build: `npm run typecheck; npm run lint; npm test; npm run build`.
5. Build & deploy OpenNext: `npm run cf:deploy`.

### Rollback nhanh
- Cloudflare Dashboard → **Workers & Pages → `go-and-go` → Deployments** → chọn bản ổn định trước đó và **Rollback**.
- Nếu có sự cố do migration mới, các thay đổi của `0021` đều tương thích ngược (thêm bảng/cột nullable/RPC mới) nên app vẫn có nhánh fallback an toàn.

### Checklist sau khi triển khai
- [ ] `GET https://thiennhan.cv/api/health` trả `200 OK` (`database: "ok"`, `cache: "ok"`, `storage: "ok"`).
- [ ] Đăng nhập Email & Google hoạt động; tài khoản bị khóa bị chặn ngay tại `/login?auth_error=account_banned`.
- [ ] Tạo phòng mới (ảnh bìa + GPS), upload nhiều ảnh trên điện thoại (trực tiếp R2 + nén ảnh + nút Hủy).
- [ ] Mở 2 thiết bị trong cùng phòng: thêm ảnh, xóa mềm ảnh/bình luận, thả tim và rời/gỡ thành viên đồng bộ Realtime ngay.
- [ ] Kiểm tra `/admin` (Dual-Key): tổng quan hiển thị `r2_cleanup_queue`, sắp xếp "Đông thành viên" / "Nhiều ảnh nhất" đúng toàn DB.
- [ ] Chạy thử workflow GitHub Actions **Seasonal AI Prepare Cron** xác nhận nhận HTTP `200` / `207` và xử lý dọn upload dang dở.

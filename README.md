# Đi Đâu Đây

Webapp tiếng Việt ưu tiên điện thoại dành cho mọi người và mọi buổi trong ngày (Sáng, Trưa, Chiều, Tối, Vui chơi · Tự do), kết nối **Supabase** (Postgres, Email Auth, Realtime) và **Cloudflare R2** (lưu trữ ảnh đại diện & ảnh bài đăng). Hỗ trợ chuyển đổi **Dark / Light Mode**, **giao diện Giáng Sinh tự động** từ 01/12 đến hết 28/12 theo giờ Việt Nam, hiệu ứng tuyết tôn trọng cài đặt Giảm chuyển động và **Splash Screen** chào mùa mới mỗi phiên mở trình duyệt. Có thể cấu hình lịch theo mùa bằng `NEXT_PUBLIC_SEASON_THEME`.

Tên miền triển khai dự kiến: **https://thiennhan.cv**.

---

## 1. Kiến trúc lưu trữ & đặt tên ảnh trên Cloudflare R2

Toàn bộ ảnh được nén/cắt trên trình duyệt qua `<canvas>` rồi server kiểm tra magic bytes & bóc sạch EXIF/GPS bằng JavaScript thuần (chạy chuẩn trên Cloudflare Workers và Node.js), sau đó lưu trong **1 bucket R2 Private** duy nhất với 3 thư mục tách biệt (`aws4fetch`):

- **Ảnh đại diện (Avatar):** `avatars/avatar_<userId>_<timestamp>.jpg` (cắt vuông tối đa 384×384, tự động xóa ảnh cũ khi đổi avatar mới).
- **Ảnh bìa phòng (Cover):** `covers/<groupId>/cover_<timestamp>.jpg` (bắt buộc khi tạo phòng 24h, hiển thị công khai trên sảnh chờ).
- **Ảnh mọi người đăng trong phòng:** `posts/<groupId>/post_<pollId>_<photoId>.jpg` (tối đa 2048px, kèm định vị tường minh lưu trong Postgres, chỉ thành viên đã tham gia mới xem được).

Ảnh được cấp liên kết tạm thời (**Presigned GET URL**) từ Next.js Server sau khi đã kiểm tra quyền xem (khách chỉ xem trước ảnh bìa phòng công khai; địa điểm chi tiết, ảnh trong phòng và bình luận yêu cầu tham gia phòng).

---

## 2. Hướng dẫn kết nối Supabase (`go-and-go`)

1. Vào **Supabase Dashboard → Project `go-and-go` → SQL Editor → New query**.
2. Dán toàn bộ nội dung file [0001_init_supabase_r2.sql](file:///d:/Cursor/go-and-go/supabase/migrations/0001_init_supabase_r2.sql) và bấm **Run**.
3. Tạo thêm 1 query mới, dán toàn bộ nội dung file [0002_room_cover_likes_comments.sql](file:///d:/Cursor/go-and-go/supabase/migrations/0002_room_cover_likes_comments.sql) và bấm **Run** (bổ sung cột ảnh bìa, bảng `photo_likes`, `room_comments` và chính sách bảo mật Way B).
3. Vào **Project Settings → API Keys**, copy **Project URL** (`https://xwqwpshrldzhnwwadytb.supabase.co`) và **anon / publishable key**.
4. Vào **Authentication → URL Configuration**:
   - **Site URL:** `http://localhost:3000` (deploy đổi thành `https://thiennhan.cv`).
   - **Redirect URLs:** thêm `http://localhost:3000/**` và `https://thiennhan.cv/**`.
5. **Cơ chế xác thực & bảo mật phiên (`access_token` / `refresh_token` + Kích hoạt Email):**
   - Đăng ký dùng Email + Mật khẩu (tối thiểu 8 ký tự gồm chữ & số) và bắt buộc bấm link xác nhận email (`Confirm signup`) mới được kích hoạt tài khoản.
   - Hỗ trợ đăng nhập / đăng ký nhanh bằng **Google OAuth** khởi tạo từ server (`GET /api/auth/oauth/google`), giữ nguyên chuẩn cookie `HttpOnly` + tự đồng bộ tên hiển thị từ Google vào hồ sơ. Để bật trong thực tế: thêm Authorized Redirect URI `https://xwqwpshrldzhnwwadytb.supabase.co/auth/v1/callback` trong Google Cloud Console và bật Provider **Google** ở Supabase Dashboard → Authentication → Sign In / Providers.
   - `access_token` và `refresh_token` được lưu hoàn toàn trong **cookie `HttpOnly`, `SameSite=Lax`** (tự bật `Secure` trên HTTPS production, tự làm mới qua middleware và `POST /api/auth/refresh`), bảo vệ CSRF Origin check và gắn giới hạn tần suất (rate limit) trên mọi endpoint `/api/auth/*`.
   - Khi đưa lên Cloudflare tại `thiennhan.cv`, nên bật thêm 1 rule **WAF Rate Limiting** miễn phí cho đường dẫn `/api/auth/*` để bảo vệ đa tầng ở lớp CDN.

---

## 3. Hướng dẫn kết nối Cloudflare R2

1. Vào **Cloudflare Dashboard → Storage & databases → R2 Object Storage → Create bucket**.
2. Đặt tên bucket `go-and-go-media`, chọn khu vực **Asia-Pacific (APAC)**.
3. Vào **R2 → Manage R2 API Tokens → Create API Token**:
   - Permissions: **Object Read & Write**
   - Specify bucket(s): chọn đúng `go-and-go-media`
4. Copy **Access Key ID** và **Secret Access Key** (Account ID: `edec42259af3e7651dab57f3f9d2890d`).

---

## 4. Chạy local

```powershell
cd d:\Cursor\go-and-go
Copy-Item .env.example .env.local
# Điền NEXT_PUBLIC_SUPABASE_ANON_KEY, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY vào .env.local
npm install
npm run dev
```

Mở `http://localhost:3000`.

---

## 5. Xem thử & Deploy lên Cloudflare Workers (`thiennhan.cv`)

Dự án đã tích hợp sẵn **OpenNext Cloudflare (`@opennextjs/cloudflare`)** và cấu hình tại [wrangler.jsonc](file:///d:/Cursor/go-and-go/wrangler.jsonc):

1. **Test runtime Cloudflare Workers tại local (tùy chọn):**
   - Tạo file `.dev.vars` từ `.env.local` (nếu muốn test qua Miniflare/Wrangler), rồi chạy `npm run cf:preview`.
2. **Đưa tên miền `thiennhan.cv` về Cloudflare DNS:**
   - Vào **Cloudflare Dashboard → Add a domain** → nhập `thiennhan.cv` → chọn gói Free → đổi Nameserver tại nơi đăng ký tên miền sang 2 Nameserver của Cloudflare.
3. **Nạp biến môi trường bí mật lên Worker & Deploy (khi bạn sẵn sàng):**
   ```powershell
   npx wrangler secret put NEXT_PUBLIC_SUPABASE_ANON_KEY
   npx wrangler secret put R2_ACCESS_KEY_ID
   npx wrangler secret put R2_SECRET_ACCESS_KEY
   npm run cf:deploy
   ```
   *(Nếu dùng Google Maps, thêm luôn `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` và `GOOGLE_PLACES_API_KEY`.)*
4. **Gắn Custom Domain & cập nhật Supabase Auth:**
   - Trong **Cloudflare Dashboard → Workers & Pages → `go-and-go` → Settings → Domains & Routes → Add → Custom domain**, nhập `thiennhan.cv`.
   - Vào **Supabase → Authentication → URL Configuration**, đổi **Site URL** thành `https://thiennhan.cv` và giữ cả `https://thiennhan.cv/**` trong **Redirect URLs**.

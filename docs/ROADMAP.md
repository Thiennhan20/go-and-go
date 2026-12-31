# Lộ trình kỹ thuật & phát triển tính năng — Đi Đâu Đây (`thiennhan.cv`)

> Tài liệu đối chiếu theo mã nguồn thực tế (`supabase/migrations/0001` → `0024`).
> Cập nhật ngày: **31/12/2026**.

---

## 1. Hạ tầng & nền tảng đã hoàn thiện

| Hạng mục | Trạng thái | Ghi chú |
| :--- | :--- | :--- |
| **Auth Email (Brevo SMTP) + Google OAuth** | ✅ Hoàn thiện | Cookie `HttpOnly`, mẫu email sáng/tối, kiểm tra trạng thái khóa/xóa tài khoản tại callback |
| **Cloudflare Turnstile** | ✅ Hoàn thiện | Bảo vệ `/api/auth/register`, `forgot-password`, `resend-verification`, `request-otp` |
| **Upstash Redis (Rate limit + Cache versioned)** | ✅ Hoàn thiện | Envelope có version chống cache poisoning & stampede, scoped invalidation theo user |
| **Cloudflare R2 Direct Upload & Lifecycle** | ✅ Hoàn thiện | Kiểm tra magic bytes, bóc EXIF, commit idempotent, `pending_photo_uploads`, `r2_cleanup_queue` |
| **Bản đồ OpenStreetMap + Leaflet + Nominatim** | ✅ Hoàn thiện | Miễn phí, cache Nominatim, mã QR mời phòng |
| **Admin Console Dual-Key** | ✅ Hoàn thiện | `ADMIN_USER_IDS` + `public.admin_users`, ẩn 404, Audit Logs bất biến, bảo trì & công tắc khẩn cấp |
| **Seasonal AI Studio (Gemini + Workers AI Flux)** | ✅ Hoàn thiện | 14 dịp lễ, chat chỉnh sửa SVG, cron HTTP `200`/`207`/`500` kèm dọn hàng đợi R2 |
| **Soft Delete & Trash (0019 → 0021)** | ✅ Hoàn thiện | Xóa mềm toàn hệ thống, tách biệt `deleted_with_user_id`, guard race khi purge, chỉ Super Admin hard delete |
| **Đơn giản hóa phòng 24h (0020)** | ✅ Hoàn thiện | Tạo phòng nhanh (ảnh bìa + GPS), bỏ bình chọn/đề cử địa điểm, thành viên tương tác sau 24h |

---

## 2. Tổng hợp các đợt nâng cấp vừa hoàn thành (`0021`)

- **Đợt 1 — Toàn vẹn dữ liệu:**
  - Migration `0021_data_integrity_realtime_and_admin_rpcs.sql` bổ sung `groups.deleted_with_user_id`, `pending_photo_uploads`, `r2_cleanup_queue`, partial unique index 1 chủ phòng/phòng, atomic `rpc_transfer_room_owner`, `REPLICA IDENTITY FULL` + `groups` cho Realtime, 5 index tối ưu (gỡ 1 index trùng), và 3 Admin RPC (`rpc_admin_dashboard_stats`, `rpc_admin_list_rooms`, `rpc_admin_user_counts`).
  - Upload trực tiếp R2 idempotent, kiểm tra magic bytes, không xóa nhầm R2 khi `23505`.
  - Soft Delete & Trash đồng bộ giới hạn 100/50, bảo toàn trạng thái ban khi xóa mềm/khôi phục, dọn file R2 phân trang vượt giới hạn 1.000 dòng qua hàng đợi bền vững.
- **Đợt 2 — Realtime & Trải nghiệm di động:**
  - Broadcast `room_sync` đồng bộ ngay cả soft-delete, đổi chủ phòng, gỡ thành viên và xóa phòng.
  - Pure reducer `room-hub-state.ts` chống trùng dữ liệu, giữ vị trí cuộn & `activePhotoId` trong Lightbox, xử lý mất kết nối >1 trang.
  - `PhotoUploadSheet` nén ảnh tuần tự giới hạn đồng thời (1 mobile / 2 desktop), hỗ trợ hủy upload, thử lại từng ảnh lỗi, giải phóng canvas/object URL khi unmount và báo lỗi HEIC rõ ràng.
  - Phân biệt rõ trạng thái loading / empty / error / retry trên Lobby, Feed, My Rooms, Room Hub và Admin; dùng chung `useMinuteClock` (30s, tránh hydration mismatch) và định dạng thời gian Việt Nam thông minh.
- **Đợt 3 — Hiệu năng, Chi phí & Vận hành:**
  - Sửa cache poisoning ở Redis (`versioned-envelope.ts`), scoped invalidation `invalidateUserFeedCache`, khóa ấm cache lobby, bỏ `feed: true` trên phòng riêng tư.
  - Admin Dashboard dùng `rpc_admin_dashboard_stats` + cache 30s + hiển thị trạng thái `r2_cleanup_queue`; sort/filter phòng chạy toàn bộ trên DB qua `rpc_admin_list_rooms`.
  - Lazy load các modal nặng & Leaflet CSS bằng `next/dynamic(..., { ssr: false })`.
  - Cron trả đúng HTTP `200`/`207`/`500` kèm dọn `pending_photo_uploads` & `r2_cleanup_queue`; `/api/health` kiểm tra DB/Redis/R2 chính xác.
  - Bổ sung unit regression tests (`upload-integrity`, `trash-and-owner`, `realtime-and-cache`), Playwright E2E Desktop + Mobile (`flows.spec.ts`) và tích hợp CI.
- **Đợt 4 — Refactor có kiểm soát:**
  - Tách module rõ trách nhiệm: `admin-rooms-trash.ts`, `admin-users-lifecycle.ts`, `lobby-feed.ts`, `seasonal-cron.ts`, `cron-outcome.ts`, `r2-cleanup-core.ts`, `versioned-envelope.ts`, `room-hub-state.ts`, `useRoomHubController.ts`, `use-abortable-request.ts`, `AuthProfileContext.ts`.
- **Đợt sửa lỗi toàn vẹn & ổn định (`0022` — BUG 01 → BUG 11):**
  - `profiles.hard_deleting_at` + 2-pha `rpc_begin_user_hard_delete` / `rpc_restore_admin_user` chặn race giữa restore và hard delete (trả `409`), chặn xóa phòng đang hoạt động/vừa chuyển chủ.
  - Rotate link mời nguyên tử qua `rpc_rotate_group_invite` + unique index 1 link hoạt động/phòng + Realtime đồng bộ QR/link trên `GroupClient`.
  - Transactional outbox cho `rpc_hard_delete_admin_rooms` & `rpc_hard_delete_admin_photos`; trạng thái `'exhausted'` & `rpc_claim_r2_cleanup_jobs` (`FOR UPDATE SKIP LOCKED`) tránh kẹt hàng đợi R2.
  - Sửa `useGroupRealtime` giữ `onRoomSyncEvent`, `mergeLatestPhotosPage`/`mergeLatestCommentsPage` xóa sạch item khi `hasMore=false`, trả `totalCount` chính xác từ server, tính lại `canDelete` trên trang cũ sau chuyển chủ.
  - `fetchViewerJoinedPublicGroups` ném lỗi thay vì cache Feed rỗng; `/api/health` kiểm tra `HEAD` bucket R2 thật (timeout `2.5s`, cache `60s`); sửa `keepCoords` ở `CreateRoomModal`, ưu tiên tọa độ ở `buildGoogleMapsPlaceUrl` và các cải thiện UX nhỏ (nút *"Xem thêm ảnh"*, xếp chồng toast, thông báo Feed rõ hơn).
- **Đa định dạng ảnh, video & nâng cấp trải nghiệm (`0023` → `0024`):**
  - Vị trí tùy chọn + nâng độ chính xác GPS miễn phí (`geolocation-core.ts`), ẩn toàn bộ hiển thị location khỏi UI người dùng để giữ bố cục gọn gàng.
  - Splashscreen thống nhất mượt 1 lần duy nhất (`/login` giữ `○ Static`), dọn loading skeleton thừa trên User & Admin.
  - Live WebRTC Camera (`LiveCameraCapture`) xoay cam trước/sau (chuyên chụp ảnh).
  - Hỗ trợ đa định dạng ảnh (`JPG/PNG/WebP/AVIF/BMP`, GIF/WebP động giữ chuyển động, HEIC/HEIF qua `heic-to/csp` lazy-load) & video (`MP4/MOV/WebM/M4V/3GP/OGG/MKV` tối đa 100 MB qua Direct R2 Presigned PUT + streaming `?download=1`).
  - Tìm kiếm & ghim phòng yêu thích trong `/my-rooms` (`group_members.pinned_at`).
  - Album trong phòng nhóm theo ngày Việt Nam (`Hôm nay`, `Hôm qua`, `Thứ ..., dd/mm`).
  - Báo cáo nội dung vi phạm (`content_reports`) gửi thẳng sang tab **Báo cáo** trong `/admin/moderation`, kèm lọc `Chỉ ảnh` / `Chỉ video` và hiển thị thời lượng video.

---

## 3. Giai đoạn tiếp theo — Đề xuất tính năng mới (Chỉ phân tích, chưa triển khai)

Sắp xếp theo thứ tự ưu tiên **giá trị / chi phí**:

| Ưu tiên | Tính năng | Độ phức tạp | Chi phí hạ tầng | DB cần bổ sung |
| :---: | :--- | :---: | :---: | :--- |
| **1** | **Tìm kiếm phòng đã tham gia** (`/my-rooms`) | Thấp | \$0 | Dùng index hiện có trên `group_members`/`groups` |
| **2** | **Chủ phòng tự chuyển quyền sở hữu** | Thấp | \$0 | Tái sử dụng ngay `rpc_transfer_room_owner` (`0021`) |
| **3** | **Tùy chỉnh thời hạn link mời** (1 ngày / 7 ngày / 1 năm / không hạn) | Thấp | \$0 | Thêm cột `ttl_preset` tùy chọn hoặc tính `expires_at` tại API |
| **4** | **Album ảnh phân chia theo ngày** | Thấp–TB | \$0 | Không đổi schema (group client theo `Asia/Ho_Chi_Minh`) |
| **5** | **Ghim phòng yêu thích** | Thấp | \$0 | Thêm cột `pinned_at timestamptz` vào `group_members` |
| **6** | **Báo cáo ảnh & bình luận không phù hợp** | TB | \$0 | Bảng `content_reports` + tab xử lý trong Admin |
| **7** | **Số lượng nội dung chưa đọc theo phòng** | TB | Thấp (read DB) | Bảng `room_read_cursors (group_id, user_id, last_photo_at, last_comment_at)` |
| **8** | **Thông báo trong app khi có ảnh/bình luận mới** | TB | Thấp | Bảng `notifications` + Realtime channel theo `user_id` |
| **9** | **Chọn nhiều ảnh và tải xuống** | TB | Băng thông R2 | Không đổi DB (tải từng file hoặc đóng gói ZIP trên client) |
| **10** | **Tải toàn bộ album ảnh của phòng** | TB–Cao | Băng thông R2 | Nên stream ZIP phía client để tránh quá tải RAM Workers |
| **11** | **Bản đồ kỷ niệm các vị trí check-in** | TB | \$0 (OSM/Leaflet) | Dùng `location_lat`/`location_lng` sẵn có trên `lunch_photos` |
| **12** | **PWA & Web Push Notification** | Cao | \$0–Thấp | Bảng `push_subscriptions` + Web Push VAPID + Service Worker |

---

## 4. Ghi chú bảo mật & vận hành
- Không ghi URL Supabase thật, R2 Account ID, Upstash hostname hay API key vào tài liệu công khai.
- Trước khi triển khai production mới, xoay vòng các secret nếu từng xuất hiện trong ảnh chụp màn hình hoặc log cũ.
- Giữ nguyên bảng/cột lịch sử cũ để bảo toàn dữ liệu; không tự động xóa dữ liệu người dùng.

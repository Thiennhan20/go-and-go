# Bộ Email Templates Sáng / Tối — Đi Đâu Đây

Toàn bộ file HTML trong thư mục này được sinh từ 1 nguồn chung tại [scripts/build-email-templates.mjs](../../scripts/build-email-templates.mjs) để giữ đồng bộ màu sắc, typography và chế độ **Light / Dark Mode** của `thiennhan.cv`.

Nếu cần chỉnh sửa câu chữ hay màu sắc, hãy sửa trong [scripts/build-email-templates.mjs](../../scripts/build-email-templates.mjs) rồi chạy lại:

```bash
node scripts/build-email-templates.mjs
```

---

## Bảng đối chiếu copy-paste vào Supabase Dashboard (`Authentication → Emails → Templates`)

> **Checklist đồng bộ cấu hình trước khi test:**
> - **Brevo (`Senders, domains, IPs` → `Senders`) & Supabase (`Emails` → `SMTP Settings`):** dùng người gửi `Đi Đâu Đây <go-and-go@thiennhan.cv>`.
> - **Supabase (`Authentication` → `URL Configuration`):** đảm bảo **Site URL** là `https://thiennhan.cv` (**không** có dấu `/` ở cuối) và **Redirect URLs** đã có `https://thiennhan.cv/**`.
> - **Cloudflare Worker:** Nhớ push git / deploy lại app sau khi cập nhật `src/app/auth/callback/route.ts`.

### 1. Nhóm `Authentication` (6 mẫu — dán đủ cả 6)

| Mục trên Supabase | Trạng thái | Subject (copy vào ô Subject) | File HTML (copy toàn bộ dán vào Body → Source) |
|---|---|---|---|
| **Confirm sign up** | Mặc định bật | `Xác nhận email để kích hoạt tài khoản — Đi Đâu Đây` | `01-confirm-signup.html` |
| **Invite user** | Mặc định bật | `Bạn nhận được lời mời tham gia Đi Đâu Đây` | `02-invite-user.html` |
| **Magic link or OTP** | Mặc định bật | `Liên kết đăng nhập một chạm — Đi Đâu Đây` | `03-magic-link.html` |
| **Change email address** | Mặc định bật | `Xác nhận đổi địa chỉ email — Đi Đâu Đây` | `04-change-email.html` |
| **Reset password** | Mặc định bật | `Đặt lại mật khẩu tài khoản — Đi Đâu Đây` | `05-reset-password.html` |
| **Reauthentication** | Mặc định bật | `Mã xác minh bảo mật — Đi Đâu Đây` | `06-reauthentication.html` |

### 2. Nhóm `Security` (7 mẫu — khuyên bật `Password changed` & `Email address changed`)

| Mục trên Supabase | Khuyên dùng | Subject (copy vào ô Subject) | File HTML (copy toàn bộ dán vào Body → Source) |
|---|---|---|---|
| **Password changed** | Khuyên BẬT | `Mật khẩu tài khoản đã được thay đổi — Đi Đâu Đây` | `07-security-password-changed.html` |
| **Email address changed** | Khuyên BẬT | `Địa chỉ email tài khoản đã thay đổi — Đi Đâu Đây` | `08-security-email-changed.html` |
| **Phone number changed** | Có thể giữ TẮT (chưa dùng Phone Auth) | `Số điện thoại tài khoản đã thay đổi — Đi Đâu Đây` | `09-security-phone-changed.html` |
| **Sign-in method linked** | Tùy chọn BẬT/TẮT (nhắc khi liên kết Google) | `Đã liên kết phương thức đăng nhập mới — Đi Đâu Đây` | `10-security-identity-linked.html` |
| **Sign-in method removed** | Tùy chọn BẬT/TẮT | `Đã gỡ một phương thức đăng nhập — Đi Đâu Đây` | `11-security-identity-unlinked.html` |
| **MFA method added** | Có thể giữ TẮT (chưa dùng MFA) | `Đã bật thêm xác thực 2 bước (MFA) — Đi Đâu Đây` | `12-security-mfa-added.html` |
| **MFA method removed** | Có thể giữ TẮT (chưa dùng MFA) | `Đã gỡ phương thức xác thực 2 bước (MFA) — Đi Đâu Đây` | `13-security-mfa-removed.html` |

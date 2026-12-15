-- ============================================================================
-- Đi Đâu Đây - Migration 0013:
--   Thêm cột `default_avatar_key` trên `public.profiles` để giữ lại ảnh gốc
--   (Google hoặc null cho tài khoản Email) khi người dùng đổi sang ảnh mới,
--   cho phép gỡ ảnh mới để tự động khôi phục lại ảnh gốc ban đầu.
-- ============================================================================

begin;

alter table public.profiles
  add column if not exists default_avatar_key text;

-- Backfill cho các tài khoản Google hiện tại đang giữ ảnh gốc ở `avatar_key`
update public.profiles
set default_avatar_key = avatar_key
where auth_provider = 'google'
  and avatar_key is not null
  and default_avatar_key is null;

commit;


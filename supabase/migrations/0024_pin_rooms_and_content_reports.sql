-- 0024_pin_rooms_and_content_reports.sql
-- Bổ sung:
--   1. Cột pinned_at trên public.group_members để ghim phòng yêu thích trong /my-rooms.
--   2. Bảng public.content_reports để người dùng báo cáo ảnh/video/bình luận vi phạm
--      gửi sang trang Kiểm duyệt Admin (/admin/moderation?tab=reports).
-- Idempotent và an toàn cho dữ liệu hiện có.

begin;

-- 1. Ghim phòng yêu thích trên bảng group_members
alter table public.group_members
  add column if not exists pinned_at timestamptz;

create index if not exists idx_group_members_user_pinned
  on public.group_members (user_id, pinned_at desc, id desc)
  where pinned_at is not null;

-- 2. Bảng báo cáo nội dung vi phạm
create table if not exists public.content_reports (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  target_type text not null check (target_type in ('photo', 'comment')),
  target_id uuid not null,
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  reason text not null check (reason in ('inappropriate', 'spam', 'harassment', 'copyright', 'other')),
  details text check (details is null or char_length(details) <= 300),
  status text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  resolution_note text check (resolution_note is null or char_length(resolution_note) <= 300),
  created_at timestamptz not null default now()
);

create unique index if not exists uq_content_reports_open_per_reporter
  on public.content_reports (reporter_id, target_type, target_id)
  where status = 'open';

create index if not exists idx_content_reports_status_created
  on public.content_reports (status, created_at desc, id desc);

create index if not exists idx_content_reports_target
  on public.content_reports (target_type, target_id);

alter table public.content_reports enable row level security;

-- Chỉ service_role truy cập trực tiếp (user gửi qua API đã xác thực thành viên phòng)
revoke all on table public.content_reports from public, anon, authenticated;
grant select, insert, update, delete on table public.content_reports to service_role;

commit;

notify pgrst, 'reload schema';


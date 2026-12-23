-- ============================================================================
-- Đi Đâu Đây - Migration 0017: Toàn quyền Quản trị, App Settings, Ban tức thì
--   1. Tạo bảng `public.app_settings` (singleton id = 1, chỉ service_role)
--   2. Thêm cột khóa tài khoản trên `public.profiles` (`banned_until`, `ban_reason`, `banned_by`)
--      và cập nhật trigger `protect_profile_sensitive_columns()` khóa cả 3 cột này
--   3. Thêm index lọc nhanh cho `public.admin_audit_logs`
--   4. Cho phép xóa người dùng an toàn bằng `ON DELETE SET NULL` cho các FK phụ
--      (`group_places.created_by`, `daily_polls.finalized_by`, `group_invites.created_by`,
--       `daily_polls.opened_by`, `poll_nominations.nominated_by`, `place_visits.confirmed_by`)
-- ============================================================================

-- 1. Bảng cấu hình vận hành toàn cục (singleton id = 1)
create table if not exists public.app_settings (
  id integer primary key default 1 check (id = 1),
  maintenance_mode boolean not null default false,
  maintenance_message text not null default 'Hệ thống đang bảo trì ngắn để nâng cấp. Vui lòng quay lại sau ít phút.',
  allow_registrations boolean not null default true,
  allow_room_creation boolean not null default true,
  allow_photo_uploads boolean not null default true,
  global_notice_enabled boolean not null default false,
  global_notice_text text not null default '',
  global_notice_tone text not null default 'info'
    check (global_notice_tone in ('info', 'warning', 'danger', 'success')),
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);

create index if not exists app_settings_updated_by_idx
  on public.app_settings (updated_by);

alter table public.app_settings enable row level security;
revoke all on table public.app_settings from public, anon, authenticated;
grant select, insert, update, delete on table public.app_settings to service_role;

insert into public.app_settings (id)
values (1)
on conflict (id) do nothing;

-- 2. Cột khóa tài khoản tức thì trên public.profiles
alter table public.profiles
  add column if not exists banned_until timestamptz,
  add column if not exists ban_reason text,
  add column if not exists banned_by uuid references auth.users (id) on delete set null;

create index if not exists profiles_banned_until_idx
  on public.profiles (banned_until)
  where banned_until is not null;

create index if not exists profiles_banned_by_idx
  on public.profiles (banned_by);

-- Cập nhật trigger khóa cột nhạy cảm (GIỮ KHÔNG dùng SECURITY DEFINER để current_user đúng role gọi)
create or replace function public.protect_profile_sensitive_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.auth_provider := 'email';
      new.google_sub := null;
      new.default_avatar_key := null;
      new.banned_until := null;
      new.ban_reason := null;
      new.banned_by := null;
      return new;
    end if;

    if tg_op = 'UPDATE' then
      if (
        new.email is distinct from old.email
        or new.auth_provider is distinct from old.auth_provider
        or new.google_sub is distinct from old.google_sub
        or new.default_avatar_key is distinct from old.default_avatar_key
        or new.banned_until is distinct from old.banned_until
        or new.ban_reason is distinct from old.ban_reason
        or new.banned_by is distinct from old.banned_by
      ) then
        raise exception 'FORBIDDEN_PROFILE_COLUMN_UPDATE' using errcode = '42501';
      end if;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_profile_sensitive_columns on public.profiles;
create trigger trg_protect_profile_sensitive_columns
  before insert or update on public.profiles
  for each row
  execute procedure public.protect_profile_sensitive_columns();

-- 3. Index lọc nhanh cho nhật ký quản trị
create index if not exists admin_audit_logs_action_created_idx
  on public.admin_audit_logs (action, created_at desc, id desc);

create index if not exists admin_audit_logs_target_type_created_idx
  on public.admin_audit_logs (target_type, created_at desc, id desc);

-- 4. Chuyển các khóa ngoại phụ tham chiếu profiles sang ON DELETE SET NULL
--    để xóa tài khoản an toàn (kể cả khi user từng tạo invite/poll/nomination/place/visit)
alter table public.group_places
  drop constraint if exists group_places_created_by_fkey;
alter table public.group_places
  add constraint group_places_created_by_fkey
  foreign key (created_by) references public.profiles (id) on delete set null;

alter table public.daily_polls
  drop constraint if exists daily_polls_finalized_by_fkey;
alter table public.daily_polls
  add constraint daily_polls_finalized_by_fkey
  foreign key (finalized_by) references public.profiles (id) on delete set null;

alter table public.group_invites
  alter column created_by drop not null;
alter table public.group_invites
  drop constraint if exists group_invites_created_by_fkey;
alter table public.group_invites
  add constraint group_invites_created_by_fkey
  foreign key (created_by) references public.profiles (id) on delete set null;

alter table public.daily_polls
  alter column opened_by drop not null;
alter table public.daily_polls
  drop constraint if exists daily_polls_opened_by_fkey;
alter table public.daily_polls
  add constraint daily_polls_opened_by_fkey
  foreign key (opened_by) references public.profiles (id) on delete set null;

alter table public.poll_nominations
  alter column nominated_by drop not null;
alter table public.poll_nominations
  drop constraint if exists poll_nominations_nominated_by_fkey;
alter table public.poll_nominations
  add constraint poll_nominations_nominated_by_fkey
  foreign key (nominated_by) references public.profiles (id) on delete set null;

alter table public.place_visits
  alter column confirmed_by drop not null;
alter table public.place_visits
  drop constraint if exists place_visits_confirmed_by_fkey;
alter table public.place_visits
  add constraint place_visits_confirmed_by_fkey
  foreign key (confirmed_by) references public.profiles (id) on delete set null;


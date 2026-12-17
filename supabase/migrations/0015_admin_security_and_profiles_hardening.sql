-- ============================================================================
-- Đi Đâu Đây - Migration 0015:
--   1. Tạo bảng quản trị viên `public.admin_users` & nhật ký `public.admin_audit_logs`
--      (bật RLS, KHÔNG cấp bất kỳ policy/quyền nào cho `anon`/`authenticated`)
--   2. Vá bảo mật cột nhạy cảm trên `public.profiles`:
--      chặn `authenticated`/`anon` tự sửa `email`, `auth_provider`, `google_sub`, `default_avatar_key`
-- ============================================================================

-- 1. Bảng admin_users (chỉ service_role được phép đọc/ghi)
create table if not exists public.admin_users (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role text not null default 'admin' check (role in ('super_admin', 'admin')),
  note text,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists admin_users_created_by_idx
  on public.admin_users (created_by);

alter table public.admin_users enable row level security;
revoke all on table public.admin_users from public, anon, authenticated;
grant select, insert, update, delete on table public.admin_users to service_role;

-- 2. Bảng admin_audit_logs (append-only, chỉ service_role được phép đọc/ghi)
create table if not exists public.admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid references auth.users (id) on delete set null,
  actor_email text,
  action text not null,
  target_type text not null,
  target_id text,
  metadata jsonb not null default '{}'::jsonb,
  ip_address text,
  user_agent text,
  created_at timestamptz not null default now()
);

create index if not exists admin_audit_logs_created_at_idx
  on public.admin_audit_logs (created_at desc, id desc);

create index if not exists admin_audit_logs_actor_idx
  on public.admin_audit_logs (actor_user_id, created_at desc);

alter table public.admin_audit_logs enable row level security;
revoke all on table public.admin_audit_logs from public, anon, authenticated;
grant select, insert on table public.admin_audit_logs to service_role;

-- 3. Trigger khóa cột nhạy cảm trên public.profiles
--    Chú ý: KHÔNG dùng `security definer` để `current_user` phản ánh đúng role đang gọi.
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
      return new;
    end if;

    if tg_op = 'UPDATE' then
      if (
        new.email is distinct from old.email
        or new.auth_provider is distinct from old.auth_provider
        or new.google_sub is distinct from old.google_sub
        or new.default_avatar_key is distinct from old.default_avatar_key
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

-- ============================================================================
-- HƯỚNG DẪN KÍCH HOẠT SUPER ADMIN ĐẦU TIÊN (chạy thủ công trong Supabase SQL Editor):
--   insert into public.admin_users (user_id, role, note)
--   values ('<UUID_NGUOI_DUNG_TRONG_AUTH_USERS>', 'super_admin', 'Chủ hệ thống')
--   on conflict (user_id) do update
--     set role = excluded.role,
--         note = excluded.note,
--         updated_at = now();
-- Sau đó gắn thêm chính UUID đó vào biến môi trường bí mật `ADMIN_USER_IDS`
-- (trong `.env.local` và Cloudflare Workers Secrets).
-- ============================================================================


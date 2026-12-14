-- ============================================================================
-- Đi Đâu Đây - Migration 0007:
--   1. Mật khẩu cho phòng riêng tư (`groups.has_password` + bảng `group_secrets` khóa RLS hoàn toàn)
--   2. Khóa RLS bảng `profiles` (chỉ đọc dòng của chính mình; thông tin công khai tên/avatar qua `rpc_public_profiles`)
--   3. Khóa RLS bảng `groups` và các bảng chi tiết trong phòng; mở view `lobby_groups_public` che tọa độ với non-member
--   4. Cập nhật `rpc_lobby_room_stats`, `rpc_create_group` và bổ sung `rpc_set_group_password`
-- ============================================================================

-- 1. Cột & bảng lưu mật khẩu phòng riêng tư
alter table public.groups
  add column if not exists has_password boolean not null default false;

create table if not exists public.group_secrets (
  group_id uuid primary key references public.groups (id) on delete cascade,
  password_hash text not null,
  updated_at timestamptz not null default now()
);

alter table public.group_secrets enable row level security;
-- Cố tình KHÔNG tạo bất kỳ policy SELECT/INSERT/UPDATE/DELETE nào cho anon/authenticated.
-- Chỉ service_role và hàm SECURITY DEFINER mới có quyền đọc/ghi bảng này.

-- 2. Khóa RLS bảng `profiles` (ngăn lộ email & google_sub qua Supabase REST)
drop policy if exists profiles_select_public_or_member on public.profiles;
drop policy if exists profiles_select_self on public.profiles;

create policy profiles_select_self on public.profiles
  for select to authenticated
  using (id = (select auth.uid()));

create or replace function public.rpc_public_profiles(p_user_ids uuid[])
returns table (
  id uuid,
  display_name text,
  avatar_key text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    p.id,
    p.display_name,
    p.avatar_key
  from public.profiles p
  where p.id = any(coalesce(p_user_ids, '{}'::uuid[]))
    and (
      p.id = (select auth.uid())
      or public.shares_group_with(p.id)
      or exists (
        select 1
        from public.groups g
        where g.created_by = p.id
      )
      or exists (
        select 1
        from public.group_members gm
        join public.groups g on g.id = gm.group_id
        where gm.user_id = p.id
          and g.visibility = 'public'
      )
    );
$$;

grant execute on function public.rpc_public_profiles(uuid[]) to anon, authenticated;

-- 3. View sảnh công khai (che meeting_lat / meeting_lng / meeting_label nếu chưa là thành viên)
-- Lưu ý: dùng SECURITY INVOKER = false (mặc định owner) để truy vấn được tên/ảnh bìa/mô tả phòng trên sảnh
-- ngay cả khi bảng `groups` đã khóa RLS chỉ cho thành viên.
create or replace view public.lobby_groups_public as
select
  g.id,
  g.name,
  g.created_by,
  g.visibility,
  g.session_type,
  g.description,
  g.cover_storage_path,
  g.has_password,
  g.expires_at,
  case when public.is_group_member(g.id) then g.meeting_lat else null end as meeting_lat,
  case when public.is_group_member(g.id) then g.meeting_lng else null end as meeting_lng,
  case when public.is_group_member(g.id) then g.meeting_label else null end as meeting_label,
  g.search_radius_m,
  g.created_at,
  g.updated_at
from public.groups g;

grant select on public.lobby_groups_public to anon, authenticated;

-- Khóa RLS bảng `groups` và các bảng chi tiết phòng chỉ cho thành viên đã tham gia
drop policy if exists groups_select_lobby on public.groups;
drop policy if exists groups_select_member on public.groups;
create policy groups_select_member on public.groups
  for select to authenticated
  using ((select public.is_group_member(id)));

drop policy if exists group_members_select_public_or_member on public.group_members;
drop policy if exists group_members_select_member on public.group_members;
create policy group_members_select_member on public.group_members
  for select to authenticated
  using ((select public.is_group_member(group_id)));

drop policy if exists group_places_select_public_or_member on public.group_places;
drop policy if exists group_places_select_member on public.group_places;
create policy group_places_select_member on public.group_places
  for select to authenticated
  using ((select public.is_group_member(group_id)));

drop policy if exists daily_polls_select_public_or_member on public.daily_polls;
drop policy if exists daily_polls_select_member on public.daily_polls;
create policy daily_polls_select_member on public.daily_polls
  for select to authenticated
  using ((select public.is_group_member(group_id)));

drop policy if exists poll_nominations_select_public_or_member on public.poll_nominations;
drop policy if exists poll_nominations_select_member on public.poll_nominations;
create policy poll_nominations_select_member on public.poll_nominations
  for select to authenticated
  using ((select public.is_group_member(group_id)));

drop policy if exists poll_votes_select_public_or_member on public.poll_votes;
drop policy if exists poll_votes_select_member on public.poll_votes;
create policy poll_votes_select_member on public.poll_votes
  for select to authenticated
  using ((select public.is_group_member(group_id)));

drop policy if exists place_visits_select_public_or_member on public.place_visits;
drop policy if exists place_visits_select_member on public.place_visits;
create policy place_visits_select_member on public.place_visits
  for select to authenticated
  using ((select public.is_group_member(group_id)));

-- 4. Cập nhật `rpc_lobby_room_stats` trả kèm trạng thái poll mới nhất để không phải SELECT bảng daily_polls cho khách
drop function if exists public.rpc_lobby_room_stats(uuid[]);

create or replace function public.rpc_lobby_room_stats(p_group_ids uuid[])
returns table (
  group_id uuid,
  member_count bigint,
  photo_count bigint,
  like_count bigint,
  comment_count bigint,
  latest_poll_status text,
  latest_poll_expires_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    g.id as group_id,
    (select count(*) from public.group_members gm where gm.group_id = g.id) as member_count,
    (select count(*) from public.lunch_photos lp where lp.group_id = g.id) as photo_count,
    (select count(*) from public.photo_likes pl where pl.group_id = g.id) as like_count,
    (select count(*) from public.room_comments rc where rc.group_id = g.id) as comment_count,
    lp_latest.status as latest_poll_status,
    lp_latest.expires_at as latest_poll_expires_at
  from public.groups g
  left join lateral (
    select dp.status, dp.expires_at
    from public.daily_polls dp
    where dp.group_id = g.id
    order by dp.created_at desc
    limit 1
  ) lp_latest on true
  where g.id = any(coalesce(p_group_ids, '{}'::uuid[]));
$$;

grant execute on function public.rpc_lobby_room_stats(uuid[]) to anon, authenticated;

-- 5. Cập nhật `rpc_create_group` hỗ trợ `p_password_hash` cho phòng riêng tư
drop function if exists public.rpc_create_group(
  text,
  double precision,
  double precision,
  text,
  text,
  text,
  text,
  uuid,
  text
);

create or replace function public.rpc_create_group(
  p_name text,
  p_meeting_lat double precision default null,
  p_meeting_lng double precision default null,
  p_meeting_label text default null,
  p_visibility text default 'public',
  p_session_type text default 'hangout',
  p_description text default null,
  p_group_id uuid default null,
  p_cover_storage_path text default null,
  p_password_hash text default null
)
returns public.groups
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_group public.groups;
  v_group_id uuid := coalesce(p_group_id, gen_random_uuid());
  v_cover_path text := nullif(trim(coalesce(p_cover_storage_path, '')), '');
  v_visibility text := case when p_visibility = 'private' then 'private' else 'public' end;
  v_password_hash text := nullif(trim(coalesce(p_password_hash, '')), '');
  v_has_password boolean := (v_visibility = 'private' and v_password_hash is not null);
  v_token text;
  v_expires_at timestamptz := now() + interval '24 hours';
begin
  if v_user_id is null then
    raise exception 'UNAUTHORIZED';
  end if;

  if trim(coalesce(p_name, '')) = '' then
    raise exception 'INVALID_GROUP_NAME';
  end if;

  insert into public.groups (
    id,
    name,
    created_by,
    meeting_lat,
    meeting_lng,
    meeting_label,
    visibility,
    session_type,
    description,
    cover_storage_path,
    has_password,
    expires_at
  )
  values (
    v_group_id,
    trim(p_name),
    v_user_id,
    p_meeting_lat,
    p_meeting_lng,
    nullif(trim(coalesce(p_meeting_label, '')), ''),
    v_visibility,
    case
      when p_session_type in ('morning', 'lunch', 'afternoon', 'evening', 'hangout')
      then p_session_type
      else 'hangout'
    end,
    nullif(trim(coalesce(p_description, '')), ''),
    v_cover_path,
    v_has_password,
    v_expires_at
  )
  returning * into v_group;

  if v_has_password then
    insert into public.group_secrets (group_id, password_hash)
    values (v_group.id, v_password_hash)
    on conflict (group_id) do update
      set password_hash = excluded.password_hash,
          updated_at = now();
  end if;

  insert into public.group_members (group_id, user_id, role)
  values (v_group.id, v_user_id, 'owner');

  v_token := replace(gen_random_uuid()::text, '-', '');
  insert into public.group_invites (group_id, token, created_by, expires_at)
  values (v_group.id, v_token, v_user_id, v_expires_at);

  insert into public.daily_polls (group_id, poll_date, status, opened_by, expires_at)
  values (v_group.id, public.vietnam_today(), 'open', v_user_id, v_expires_at);

  return v_group;
end;
$$;

grant execute on function public.rpc_create_group(
  text,
  double precision,
  double precision,
  text,
  text,
  text,
  text,
  uuid,
  text,
  text
) to authenticated;

-- 6. RPC đặt / đổi mật khẩu cho phòng riêng tư (chỉ chủ phòng)
create or replace function public.rpc_set_group_password(
  p_group_id uuid,
  p_password_hash text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_hash text := nullif(trim(coalesce(p_password_hash, '')), '');
begin
  if v_user_id is null then
    raise exception 'UNAUTHORIZED';
  end if;

  if not public.is_group_owner(p_group_id) then
    raise exception 'FORBIDDEN_OWNER_ONLY';
  end if;

  if v_hash is null then
    raise exception 'ROOM_PASSWORD_REQUIRED';
  end if;

  insert into public.group_secrets (group_id, password_hash, updated_at)
  values (p_group_id, v_hash, now())
  on conflict (group_id) do update
    set password_hash = excluded.password_hash,
        updated_at = now();

  update public.groups
  set has_password = true,
      updated_at = now()
  where id = p_group_id;
end;
$$;

grant execute on function public.rpc_set_group_password(uuid, text) to authenticated;


-- ============================================================================
-- Đi Đâu Đây - Migration 0014:
--   Loại bỏ hoàn toàn khái niệm "Buổi đi chơi" (`groups.session_type`)
--   1. Gỡ bỏ overload cũ/mới của 3 RPC liên quan trước khi drop cột
--   2. Xóa cột `public.groups.session_type`
--   3. Tạo lại `rpc_create_group`, `rpc_list_lobby_groups`, `rpc_get_lobby_group`
--      không còn tham số/cột `session_type`, giữ nguyên bảo mật `service_role`-only
--
-- Lưu ý thứ tự deploy:
--   Code Next.js mới tương thích ngược với DB cũ (vì `p_session_type` cũ có default).
--   Hãy deploy code mới lên Cloudflare Workers trước, rồi chạy file SQL này sau.
-- ============================================================================

begin;

-- 1. Xóa các signature cũ/mới trước khi drop cột (do SQL functions phụ thuộc vào `groups.session_type`)
drop function if exists public.rpc_create_group(
  text,
  double precision,
  double precision,
  text,
  text,
  text,
  text,
  uuid,
  text,
  text,
  uuid
);
drop function if exists public.rpc_create_group(
  text,
  double precision,
  double precision,
  text,
  text,
  text,
  uuid,
  text,
  text,
  uuid
);

drop function if exists public.rpc_list_lobby_groups(
  boolean,
  text,
  text,
  text,
  timestamptz,
  uuid,
  integer,
  uuid
);
drop function if exists public.rpc_list_lobby_groups(
  boolean,
  text,
  text,
  timestamptz,
  uuid,
  integer,
  uuid
);

drop function if exists public.rpc_get_lobby_group(uuid, uuid);

-- 2. Xóa cột `session_type` khỏi bảng `public.groups`
alter table public.groups
  drop column if exists session_type;

-- 3. Tạo lại 3 RPC không còn `session_type`

create function public.rpc_create_group(
  p_name text,
  p_meeting_lat double precision default null,
  p_meeting_lng double precision default null,
  p_meeting_label text default null,
  p_visibility text default 'public',
  p_description text default null,
  p_group_id uuid default null,
  p_cover_storage_path text default null,
  p_password_hash text default null,
  p_user_id uuid default null
)
returns public.groups
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := app_private.resolve_rpc_actor(p_user_id);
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

create function public.rpc_list_lobby_groups(
  p_show_expired boolean default false,
  p_visibility text default null,
  p_query text default null,
  p_cursor_ts timestamptz default null,
  p_cursor_id uuid default null,
  p_limit integer default 9,
  p_viewer_id uuid default null
)
returns table (
  id uuid,
  name text,
  created_by uuid,
  visibility text,
  description text,
  cover_storage_path text,
  has_password boolean,
  expires_at timestamptz,
  meeting_lat double precision,
  meeting_lng double precision,
  meeting_label text,
  search_radius_m integer,
  created_at timestamptz,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  with viewer as (
    select app_private.resolve_rpc_actor(p_viewer_id) as uid
  )
  select
    g.id,
    g.name,
    g.created_by,
    g.visibility,
    g.description,
    g.cover_storage_path,
    g.has_password,
    g.expires_at,
    case when app_private.is_group_member_user(g.id, v.uid) then g.meeting_lat else null end as meeting_lat,
    case when app_private.is_group_member_user(g.id, v.uid) then g.meeting_lng else null end as meeting_lng,
    case when app_private.is_group_member_user(g.id, v.uid) then g.meeting_label else null end as meeting_label,
    g.search_radius_m,
    g.created_at,
    g.updated_at
  from public.groups g
  cross join viewer v
  where
    (coalesce(p_show_expired, false) or g.expires_at > now())
    and (
      nullif(trim(coalesce(p_visibility, '')), '') is null
      or g.visibility = nullif(trim(p_visibility), '')
    )
    and (
      nullif(trim(coalesce(p_query, '')), '') is null
      or g.name ilike ('%' || trim(p_query) || '%')
      or coalesce(g.description, '') ilike ('%' || trim(p_query) || '%')
    )
    and (
      p_cursor_ts is null
      or g.created_at < p_cursor_ts
      or (g.created_at = p_cursor_ts and g.id < p_cursor_id)
    )
  order by g.created_at desc, g.id desc
  limit least(greatest(coalesce(p_limit, 9), 1), 30);
$$;

create function public.rpc_get_lobby_group(
  p_group_id uuid,
  p_viewer_id uuid default null
)
returns table (
  id uuid,
  name text,
  created_by uuid,
  visibility text,
  description text,
  cover_storage_path text,
  has_password boolean,
  expires_at timestamptz,
  meeting_lat double precision,
  meeting_lng double precision,
  meeting_label text,
  search_radius_m integer,
  created_at timestamptz,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  with viewer as (
    select app_private.resolve_rpc_actor(p_viewer_id) as uid
  )
  select
    g.id,
    g.name,
    g.created_by,
    g.visibility,
    g.description,
    g.cover_storage_path,
    g.has_password,
    g.expires_at,
    case when app_private.is_group_member_user(g.id, v.uid) then g.meeting_lat else null end as meeting_lat,
    case when app_private.is_group_member_user(g.id, v.uid) then g.meeting_lng else null end as meeting_lng,
    case when app_private.is_group_member_user(g.id, v.uid) then g.meeting_label else null end as meeting_label,
    g.search_radius_m,
    g.created_at,
    g.updated_at
  from public.groups g
  cross join viewer v
  where g.id = p_group_id
  limit 1;
$$;

-- 4. Chỉ cấp quyền EXECUTE cho `service_role` (giống Migration 0011)
revoke all on function public.rpc_create_group(
  text,
  double precision,
  double precision,
  text,
  text,
  text,
  uuid,
  text,
  text,
  uuid
) from public, anon, authenticated;
grant execute on function public.rpc_create_group(
  text,
  double precision,
  double precision,
  text,
  text,
  text,
  uuid,
  text,
  text,
  uuid
) to service_role;

revoke all on function public.rpc_list_lobby_groups(
  boolean,
  text,
  text,
  timestamptz,
  uuid,
  integer,
  uuid
) from public, anon, authenticated;
grant execute on function public.rpc_list_lobby_groups(
  boolean,
  text,
  text,
  timestamptz,
  uuid,
  integer,
  uuid
) to service_role;

revoke all on function public.rpc_get_lobby_group(uuid, uuid) from public, anon, authenticated;
grant execute on function public.rpc_get_lobby_group(uuid, uuid) to service_role;

commit;

notify pgrst, 'reload schema';


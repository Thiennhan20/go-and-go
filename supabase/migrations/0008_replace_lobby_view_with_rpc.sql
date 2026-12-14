-- ============================================================================
-- Đi Đâu Đây - Migration 0008:
--   Thay thế view `public.lobby_groups_public` (bị Supabase Security Advisor
--   cảnh báo CRITICAL Security Definer View) bằng 2 hàm RPC SECURITY DEFINER
--   với `set search_path = ''`, đồng thời khóa quyền trực tiếp trên `group_secrets`.
-- ============================================================================

drop view if exists public.lobby_groups_public;

revoke all on table public.group_secrets from anon, authenticated;

create or replace function public.rpc_list_lobby_groups(
  p_show_expired boolean default false,
  p_session_type text default null,
  p_visibility text default null,
  p_query text default null,
  p_cursor_ts timestamptz default null,
  p_cursor_id uuid default null,
  p_limit integer default 9
)
returns table (
  id uuid,
  name text,
  created_by uuid,
  visibility text,
  session_type text,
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
  from public.groups g
  where
    (coalesce(p_show_expired, false) or g.expires_at > now())
    and (
      nullif(trim(coalesce(p_session_type, '')), '') is null
      or g.session_type = nullif(trim(p_session_type), '')
    )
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

grant execute on function public.rpc_list_lobby_groups(
  boolean,
  text,
  text,
  text,
  timestamptz,
  uuid,
  integer
) to anon, authenticated;

create or replace function public.rpc_get_lobby_group(
  p_group_id uuid
)
returns table (
  id uuid,
  name text,
  created_by uuid,
  visibility text,
  session_type text,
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
  from public.groups g
  where g.id = p_group_id
  limit 1;
$$;

grant execute on function public.rpc_get_lobby_group(uuid) to anon, authenticated;


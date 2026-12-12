-- Đi Đâu Đây - Migration 0003:
--   1. Sửa lỗi `function gen_random_bytes(integer) does not exist` trong `rpc_create_group`
--      khi `set search_path = ''` (dùng `gen_random_uuid()` tích hợp sẵn của PostgreSQL).
--   2. Bổ sung `p_group_id` và `p_cover_storage_path` tùy chọn để tạo phòng + đẩy ảnh bìa R2 song song.

drop function if exists public.rpc_create_group(
  text,
  double precision,
  double precision,
  text,
  text,
  text,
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
  p_cover_storage_path text default null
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
    expires_at
  )
  values (
    v_group_id,
    trim(p_name),
    v_user_id,
    p_meeting_lat,
    p_meeting_lng,
    nullif(trim(coalesce(p_meeting_label, '')), ''),
    case when p_visibility = 'private' then 'private' else 'public' end,
    case
      when p_session_type in ('morning', 'lunch', 'afternoon', 'evening', 'hangout')
      then p_session_type
      else 'hangout'
    end,
    nullif(trim(coalesce(p_description, '')), ''),
    v_cover_path,
    v_expires_at
  )
  returning * into v_group;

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


-- ============================================================================
-- Đi Đâu Đây - Migration 0020: Đơn giản hóa phòng & mở tương tác cho thành viên
--   1. Cho phép lunch_photos.poll_id = NULL (bỏ phụ thuộc luồng bình chọn).
--   2. Gỡ ràng buộc g.expires_at > now() khỏi RLS insert ảnh/bình luận/thả tim:
--      thành viên đã vào phòng vẫn tương tác bình thường sau khi phòng đóng sảnh.
--   3. rpc_create_group: không tự tạo daily_polls; link mời mặc định hạn 1 năm.
--   4. rpc_list_lobby_groups: luôn ẩn phòng đã hết hạn khỏi sảnh công khai.
--   5. rpc_lobby_room_stats: bỏ lateral join sang daily_polls.
--   (Giữ nguyên các bảng poll cũ & cột description để bảo toàn lịch sử.)
-- ============================================================================

begin;

-- 1. Cho phép ảnh không gắn poll_id
alter table public.lunch_photos
  alter column poll_id drop not null;

-- 2. Mở lại quyền tương tác (ảnh, bình luận, thả tim) cho thành viên sau 24h
drop policy if exists lunch_photos_insert_active_room on public.lunch_photos;
create policy lunch_photos_insert_active_room on public.lunch_photos
  for insert to authenticated
  with check (
    uploaded_by = (select auth.uid())
    and deleted_at is null
    and (select app_private.is_group_member(group_id))
    and exists (
      select 1
      from public.groups g
      where g.id = lunch_photos.group_id
        and g.deleted_at is null
    )
  );

drop policy if exists room_comments_insert_member on public.room_comments;
create policy room_comments_insert_member on public.room_comments
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and deleted_at is null
    and (select app_private.is_group_member(group_id))
    and exists (
      select 1
      from public.groups g
      where g.id = room_comments.group_id
        and g.deleted_at is null
    )
  );

drop policy if exists photo_likes_insert_member on public.photo_likes;
create policy photo_likes_insert_member on public.photo_likes
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (select app_private.is_group_member(group_id))
    and exists (
      select 1
      from public.lunch_photos lp
      join public.groups g on g.id = lp.group_id
      where lp.id = photo_likes.photo_id
        and lp.group_id = photo_likes.group_id
        and lp.deleted_at is null
        and g.deleted_at is null
    )
  );

-- 3. Cập nhật rpc_create_group (giữ nguyên signature từ 0014)
create or replace function public.rpc_create_group(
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
  v_invite_expires_at timestamptz := now() + interval '1 year';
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
  values (v_group.id, v_token, v_user_id, v_invite_expires_at);

  return v_group;
end;
$$;

-- 4. Cập nhật rpc_list_lobby_groups: luôn ẩn phòng hết hạn khỏi sảnh công khai
create or replace function public.rpc_list_lobby_groups(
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
    g.deleted_at is null
    and g.expires_at > now()
    and (
      nullif(trim(coalesce(p_visibility, '')), '') is null
      or g.visibility = nullif(trim(p_visibility), '')
    )
    and (
      nullif(trim(coalesce(p_query, '')), '') is null
      or g.name ilike ('%' || trim(p_query) || '%')
    )
    and (
      p_cursor_ts is null
      or g.created_at < p_cursor_ts
      or (g.created_at = p_cursor_ts and g.id < p_cursor_id)
    )
  order by g.created_at desc, g.id desc
  limit least(greatest(coalesce(p_limit, 9), 1), 30);
$$;

-- 5. Cập nhật rpc_lobby_room_stats: bỏ lateral join sang daily_polls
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
    (select count(*) from public.lunch_photos lp where lp.group_id = g.id and lp.deleted_at is null) as photo_count,
    (
      select count(*)
      from public.photo_likes pl
      where pl.group_id = g.id
        and exists (
          select 1
          from public.lunch_photos lp
          where lp.id = pl.photo_id
            and lp.deleted_at is null
        )
    ) as like_count,
    (select count(*) from public.room_comments rc where rc.group_id = g.id and rc.deleted_at is null) as comment_count,
    null::text as latest_poll_status,
    null::timestamptz as latest_poll_expires_at
  from public.groups g
  where g.id = any(coalesce(p_group_ids, '{}'::uuid[]));
$$;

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

revoke all on function public.rpc_lobby_room_stats(uuid[]) from public, anon, authenticated;
grant execute on function public.rpc_lobby_room_stats(uuid[]) to service_role;

commit;

notify pgrst, 'reload schema';


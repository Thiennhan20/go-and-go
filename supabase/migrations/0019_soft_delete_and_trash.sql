-- ============================================================================
-- Đi Đâu Đây - Migration 0019: Soft Delete & Trash System
--   - Áp dụng xóa mềm (deleted_at, deleted_by) cho: groups, lunch_photos,
--     room_comments, profiles.
--   - Khi phòng (groups) bị xóa mềm, KHÔNG ghi đè deleted_at của ảnh/bình luận con.
--     User bị chặn hoàn toàn qua RLS/RPC/query; Admin khôi phục phòng sẽ trả lại
--     nguyên trạng (không làm sống lại các ảnh/bình luận đã xóa riêng trước đó).
--   - Chỉ service_role được thay đổi deleted_at / deleted_by (qua Server API).
-- ============================================================================

begin;

-- 1. Thêm cột xóa mềm & partial indexes
alter table public.groups
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid references auth.users (id) on delete set null;

alter table public.lunch_photos
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid references auth.users (id) on delete set null;

alter table public.room_comments
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid references auth.users (id) on delete set null;

alter table public.profiles
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid references auth.users (id) on delete set null;

create index if not exists idx_groups_active_created_at_id
  on public.groups (created_at desc, id desc)
  where deleted_at is null;

create index if not exists idx_groups_deleted_at
  on public.groups (deleted_at desc, id desc)
  where deleted_at is not null;

create index if not exists idx_lunch_photos_group_active
  on public.lunch_photos (group_id, created_at desc, id desc)
  where deleted_at is null;

create index if not exists idx_lunch_photos_deleted_at
  on public.lunch_photos (deleted_at desc, id desc)
  where deleted_at is not null;

create index if not exists idx_room_comments_group_active
  on public.room_comments (group_id, created_at desc, id desc)
  where deleted_at is null;

create index if not exists idx_room_comments_deleted_at
  on public.room_comments (deleted_at desc, id desc)
  where deleted_at is not null;

create index if not exists idx_profiles_deleted_at
  on public.profiles (deleted_at desc, id desc)
  where deleted_at is not null;

-- 2. Trigger bảo vệ cột nhạy cảm & soft-delete (KHÔNG dùng SECURITY DEFINER)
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
      new.deleted_at := null;
      new.deleted_by := null;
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
        or new.deleted_at is distinct from old.deleted_at
        or new.deleted_by is distinct from old.deleted_by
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

create or replace function public.protect_group_soft_delete_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.deleted_at := null;
      new.deleted_by := null;
      return new;
    end if;

    if tg_op = 'UPDATE' then
      if (
        new.deleted_at is distinct from old.deleted_at
        or new.deleted_by is distinct from old.deleted_by
      ) then
        raise exception 'FORBIDDEN_GROUP_SOFT_DELETE_UPDATE' using errcode = '42501';
      end if;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_group_soft_delete_columns on public.groups;
create trigger trg_protect_group_soft_delete_columns
  before insert or update on public.groups
  for each row
  execute procedure public.protect_group_soft_delete_columns();

-- 3. Cập nhật helper nội bộ trong app_private để chặn phòng đã xóa mềm
create or replace function app_private.is_group_member(p_group_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.group_members gm
    join public.groups g on g.id = gm.group_id
    where gm.group_id = p_group_id
      and gm.user_id = (select auth.uid())
      and g.deleted_at is null
  );
$$;

create or replace function app_private.is_group_owner(p_group_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.group_members gm
    join public.groups g on g.id = gm.group_id
    where gm.group_id = p_group_id
      and gm.user_id = (select auth.uid())
      and gm.role = 'owner'
      and g.deleted_at is null
  );
$$;

create or replace function app_private.is_public_group(p_group_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.groups g
    where g.id = p_group_id
      and g.visibility = 'public'
      and g.deleted_at is null
  );
$$;

create or replace function app_private.shares_group_with(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user_id = (select auth.uid())
    or exists (
      select 1
      from public.group_members a
      join public.group_members b on a.group_id = b.group_id
      join public.groups g on g.id = a.group_id
      where a.user_id = (select auth.uid())
        and b.user_id = p_user_id
        and g.deleted_at is null
    );
$$;

create or replace function app_private.is_group_member_user(
  p_group_id uuid,
  p_user_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user_id is not null
    and exists (
      select 1
      from public.group_members gm
      join public.groups g on g.id = gm.group_id
      where gm.group_id = p_group_id
        and gm.user_id = p_user_id
        and g.deleted_at is null
    );
$$;

create or replace function app_private.is_group_owner_user(
  p_group_id uuid,
  p_user_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user_id is not null
    and exists (
      select 1
      from public.group_members gm
      join public.groups g on g.id = gm.group_id
      where gm.group_id = p_group_id
        and gm.user_id = p_user_id
        and gm.role = 'owner'
        and g.deleted_at is null
    );
$$;

create or replace function app_private.shares_group_with_user(
  p_viewer_id uuid,
  p_target_user_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_viewer_id is not null
    and (
      p_target_user_id = p_viewer_id
      or exists (
        select 1
        from public.group_members a
        join public.group_members b on a.group_id = b.group_id
        join public.groups g on g.id = a.group_id
        where a.user_id = p_viewer_id
          and b.user_id = p_target_user_id
          and g.deleted_at is null
      )
    );
$$;

revoke all on function app_private.is_group_member(uuid) from public, anon;
grant execute on function app_private.is_group_member(uuid) to authenticated;

revoke all on function app_private.is_group_owner(uuid) from public, anon;
grant execute on function app_private.is_group_owner(uuid) to authenticated;

revoke all on function app_private.is_public_group(uuid) from public, anon, authenticated;
revoke all on function app_private.shares_group_with(uuid) from public, anon, authenticated;
revoke all on function app_private.is_group_member_user(uuid, uuid) from public, anon, authenticated;
revoke all on function app_private.is_group_owner_user(uuid, uuid) from public, anon, authenticated;
revoke all on function app_private.shares_group_with_user(uuid, uuid) from public, anon, authenticated;

-- 4. Cập nhật RLS policies (chặn đọc/thao tác trên bản ghi đã xóa mềm & khóa hard-delete trực tiếp)
drop policy if exists groups_select_member on public.groups;
create policy groups_select_member on public.groups
  for select to authenticated
  using ((select app_private.is_group_member(id)) and deleted_at is null);

drop policy if exists groups_update_owner on public.groups;
create policy groups_update_owner on public.groups
  for update to authenticated
  using ((select app_private.is_group_owner(id)) and deleted_at is null)
  with check ((select app_private.is_group_owner(id)) and deleted_at is null);

drop policy if exists lunch_photos_select_member on public.lunch_photos;
create policy lunch_photos_select_member on public.lunch_photos
  for select to authenticated
  using ((select app_private.is_group_member(group_id)) and deleted_at is null);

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
        and g.expires_at > now()
    )
  );

drop policy if exists lunch_photos_delete_author_or_owner on public.lunch_photos;

drop policy if exists room_comments_select_member on public.room_comments;
create policy room_comments_select_member on public.room_comments
  for select to authenticated
  using ((select app_private.is_group_member(group_id)) and deleted_at is null);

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
        and g.expires_at > now()
    )
  );

drop policy if exists room_comments_delete_author_or_owner on public.room_comments;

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
        and g.expires_at > now()
    )
  );

-- 5. Cập nhật các RPC phía server (giữ quyền service_role-only)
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
    and (coalesce(p_show_expired, false) or g.expires_at > now())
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

create or replace function public.rpc_get_lobby_group(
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
    and g.deleted_at is null
  limit 1;
$$;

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

create or replace function public.rpc_preview_invite(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inv record;
begin
  select
    gi.id,
    gi.group_id,
    gi.expires_at,
    gi.revoked_at,
    g.name as group_name,
    (select count(*) from public.group_members gm where gm.group_id = g.id) as member_count
  into v_inv
  from public.group_invites gi
  join public.groups g on g.id = gi.group_id
  where gi.token = p_token
    and g.deleted_at is null;

  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  if v_inv.revoked_at is not null then
    return jsonb_build_object('status', 'revoked', 'groupName', v_inv.group_name);
  end if;

  if v_inv.expires_at <= now() then
    return jsonb_build_object('status', 'expired', 'groupName', v_inv.group_name);
  end if;

  return jsonb_build_object(
    'status', 'valid',
    'groupId', v_inv.group_id,
    'groupName', v_inv.group_name,
    'memberCount', v_inv.member_count,
    'expiresAt', v_inv.expires_at
  );
end;
$$;

create or replace function public.rpc_join_group_by_invite(
  p_token text,
  p_user_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := app_private.resolve_rpc_actor(p_user_id);
  v_inv public.group_invites;
  v_group_exists boolean;
begin
  if v_user_id is null then
    raise exception 'UNAUTHORIZED';
  end if;

  select * into v_inv
  from public.group_invites
  where token = p_token;

  if not found then
    raise exception 'INVITE_NOT_FOUND';
  end if;

  select exists (
    select 1
    from public.groups g
    where g.id = v_inv.group_id
      and g.deleted_at is null
  ) into v_group_exists;

  if not v_group_exists then
    raise exception 'GROUP_NOT_FOUND';
  end if;

  if v_inv.revoked_at is not null then
    raise exception 'INVITE_REVOKED';
  end if;

  if v_inv.expires_at <= now() then
    raise exception 'INVITE_EXPIRED';
  end if;

  insert into public.group_members (group_id, user_id, role)
  values (v_inv.group_id, v_user_id, 'member')
  on conflict (group_id, user_id) do nothing;

  return v_inv.group_id;
end;
$$;

create or replace function public.rpc_join_public_group(
  p_group_id uuid,
  p_user_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := app_private.resolve_rpc_actor(p_user_id);
  v_group public.groups;
begin
  if v_user_id is null then
    raise exception 'UNAUTHORIZED';
  end if;

  select * into v_group
  from public.groups
  where id = p_group_id
    and deleted_at is null;

  if not found then
    raise exception 'GROUP_NOT_FOUND';
  end if;

  if v_group.visibility <> 'public' then
    raise exception 'FORBIDDEN';
  end if;

  if v_group.expires_at <= now() then
    raise exception 'POLL_EXPIRED';
  end if;

  insert into public.group_members (group_id, user_id, role)
  values (p_group_id, v_user_id, 'member')
  on conflict (group_id, user_id) do nothing;

  return p_group_id;
end;
$$;

create or replace function public.rpc_open_daily_poll(
  p_group_id uuid,
  p_user_id uuid default null
)
returns public.daily_polls
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := app_private.resolve_rpc_actor(p_user_id);
  v_today date := public.vietnam_today();
  v_group public.groups;
  v_poll public.daily_polls;
begin
  if v_user_id is null then
    raise exception 'UNAUTHORIZED';
  end if;

  select * into v_group
  from public.groups
  where id = p_group_id
    and deleted_at is null;

  if not found then
    raise exception 'GROUP_NOT_FOUND';
  end if;

  if not app_private.is_group_owner_user(p_group_id, v_user_id) then
    raise exception 'FORBIDDEN_OWNER_ONLY';
  end if;

  if v_group.expires_at <= now() then
    raise exception 'POLL_EXPIRED';
  end if;

  perform public.rpc_expire_stale_polls(p_group_id, v_user_id);

  select * into v_poll
  from public.daily_polls
  where group_id = p_group_id
    and status = 'open'
    and expires_at > now()
  order by created_at desc
  limit 1;

  if found then
    return v_poll;
  end if;

  insert into public.daily_polls (group_id, poll_date, status, opened_by, expires_at)
  values (p_group_id, v_today, 'open', v_user_id, v_group.expires_at)
  returning * into v_poll;

  return v_poll;
end;
$$;

create or replace function public.rpc_public_profiles(
  p_user_ids uuid[],
  p_viewer_id uuid default null
)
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
  with viewer as (
    select app_private.resolve_rpc_actor(p_viewer_id) as uid
  )
  select
    p.id,
    case when p.deleted_at is not null then 'Tài khoản đã xóa' else p.display_name end as display_name,
    case when p.deleted_at is not null then null else p.avatar_key end as avatar_key
  from public.profiles p
  cross join viewer v
  where p.id = any(coalesce(p_user_ids, '{}'::uuid[]))
    and (
      p.id = v.uid
      or app_private.shares_group_with_user(v.uid, p.id)
      or exists (
        select 1
        from public.groups g
        where g.created_by = p.id
          and g.deleted_at is null
      )
      or exists (
        select 1
        from public.group_members gm
        join public.groups g on g.id = gm.group_id
        where gm.user_id = p.id
          and g.visibility = 'public'
          and g.deleted_at is null
      )
    );
$$;

-- 6. RPC thống kê dung lượng ảnh R2 đang nằm trong thùng rác (ảnh tự xóa hoặc thuộc phòng đã xóa mềm)
create or replace function public.rpc_admin_trash_photo_storage_bytes()
returns bigint
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sum(lp.size_bytes), 0)::bigint
  from public.lunch_photos lp
  left join public.groups g on g.id = lp.group_id
  where lp.deleted_at is not null
    or g.deleted_at is not null;
$$;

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

revoke all on function public.rpc_lobby_room_stats(uuid[]) from public, anon, authenticated;
grant execute on function public.rpc_lobby_room_stats(uuid[]) to service_role;

revoke all on function public.rpc_preview_invite(text) from public, anon, authenticated;
grant execute on function public.rpc_preview_invite(text) to service_role;

revoke all on function public.rpc_join_group_by_invite(text, uuid) from public, anon, authenticated;
grant execute on function public.rpc_join_group_by_invite(text, uuid) to service_role;

revoke all on function public.rpc_join_public_group(uuid, uuid) from public, anon, authenticated;
grant execute on function public.rpc_join_public_group(uuid, uuid) to service_role;

revoke all on function public.rpc_open_daily_poll(uuid, uuid) from public, anon, authenticated;
grant execute on function public.rpc_open_daily_poll(uuid, uuid) to service_role;

revoke all on function public.rpc_public_profiles(uuid[], uuid) from public, anon, authenticated;
grant execute on function public.rpc_public_profiles(uuid[], uuid) to service_role;

revoke all on function public.rpc_admin_trash_photo_storage_bytes() from public, anon, authenticated;
grant execute on function public.rpc_admin_trash_photo_storage_bytes() to service_role;

commit;

notify pgrst, 'reload schema';


-- ============================================================================
-- Đi Đâu Đây - Migration 0010 (Phương án A - Bước 1 / Zero-Downtime Prepare):
--   1. Giữ nguyên 4 hàm `app_private.is_group_member(uuid)`, `is_group_owner(uuid)`,
--      `is_public_group(uuid)`, `shares_group_with(uuid)` cho RLS bảng & Realtime
--   2. Bổ sung 4 helper `*_user` + `resolve_rpc_actor(p_user_id)` trong `app_private`
--   3. Cập nhật 13 hàm `public.rpc_*` nhận thêm `p_user_id` / `p_viewer_id` (DEFAULT null)
--      với DROP cả signature cũ & mới để tránh overload mơ hồ
--   4. Tạm thời GIỮ quyền `anon` / `authenticated` và MỞ THÊM cho `service_role`
--      để deploy Next.js server mới không bị downtime; Bước 2 (`0011`) sẽ thu hồi sau
-- ============================================================================

begin;

-- 1. Helper nội bộ trong `app_private` (chỉ phục vụ hàm SECURITY DEFINER)
create or replace function app_private.resolve_rpc_actor(p_user_id uuid)
returns uuid
language sql
stable
set search_path = ''
as $$
  select case
    when current_setting('role', true) = 'service_role'
      or coalesce(auth.role(), '') = 'service_role'
    then p_user_id
    else auth.uid()
  end;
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
      where gm.group_id = p_group_id
        and gm.user_id = p_user_id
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
      where gm.group_id = p_group_id
        and gm.user_id = p_user_id
        and gm.role = 'owner'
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
        where a.user_id = p_viewer_id
          and b.user_id = p_target_user_id
      )
    );
$$;

revoke all on function app_private.resolve_rpc_actor(uuid) from public, anon, authenticated;
revoke all on function app_private.is_group_member_user(uuid, uuid) from public, anon, authenticated;
revoke all on function app_private.is_group_owner_user(uuid, uuid) from public, anon, authenticated;
revoke all on function app_private.shares_group_with_user(uuid, uuid) from public, anon, authenticated;

-- 2. Drop cả signature cũ & signature mới rồi tạo lại 13 RPC theo chuẩn `p_user_id` / `p_viewer_id`

-- 2.1 rpc_create_group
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
  text
);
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

create function public.rpc_create_group(
  p_name text,
  p_meeting_lat double precision default null,
  p_meeting_lng double precision default null,
  p_meeting_label text default null,
  p_visibility text default 'public',
  p_session_type text default 'hangout',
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

-- 2.2 rpc_join_group_by_invite
drop function if exists public.rpc_join_group_by_invite(text);
drop function if exists public.rpc_join_group_by_invite(text, uuid);

create function public.rpc_join_group_by_invite(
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

-- 2.3 rpc_join_public_group
drop function if exists public.rpc_join_public_group(uuid);
drop function if exists public.rpc_join_public_group(uuid, uuid);

create function public.rpc_join_public_group(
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
  where id = p_group_id;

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

-- 2.4 rpc_expire_stale_polls
drop function if exists public.rpc_expire_stale_polls(uuid);
drop function if exists public.rpc_expire_stale_polls(uuid, uuid);

create function public.rpc_expire_stale_polls(
  p_group_id uuid,
  p_user_id uuid default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := app_private.resolve_rpc_actor(p_user_id);
  v_count integer;
begin
  if not app_private.is_public_group(p_group_id)
     and not app_private.is_group_member_user(p_group_id, v_user_id) then
    raise exception 'FORBIDDEN';
  end if;

  update public.daily_polls
  set status = 'expired'
  where group_id = p_group_id
    and status = 'open'
    and expires_at <= now();

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- 2.5 rpc_open_daily_poll
drop function if exists public.rpc_open_daily_poll(uuid);
drop function if exists public.rpc_open_daily_poll(uuid, uuid);

create function public.rpc_open_daily_poll(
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

  if not app_private.is_group_owner_user(p_group_id, v_user_id) then
    raise exception 'FORBIDDEN_OWNER_ONLY';
  end if;

  select * into v_group
  from public.groups
  where id = p_group_id;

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

-- 2.6 rpc_nominate_place
drop function if exists public.rpc_nominate_place(uuid, uuid);
drop function if exists public.rpc_nominate_place(uuid, uuid, uuid);

create function public.rpc_nominate_place(
  p_poll_id uuid,
  p_place_id uuid,
  p_user_id uuid default null
)
returns public.poll_nominations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := app_private.resolve_rpc_actor(p_user_id);
  v_poll public.daily_polls;
  v_place_group_id uuid;
  v_next_order integer;
  v_nom public.poll_nominations;
begin
  if v_user_id is null then
    raise exception 'UNAUTHORIZED';
  end if;

  select * into v_poll
  from public.daily_polls
  where id = p_poll_id
  for update;

  if not found then
    raise exception 'POLL_NOT_FOUND';
  end if;

  if not app_private.is_group_member_user(v_poll.group_id, v_user_id) then
    raise exception 'FORBIDDEN';
  end if;

  if v_poll.expires_at <= now() then
    if v_poll.status = 'open' then
      update public.daily_polls set status = 'expired' where id = v_poll.id;
    end if;
    raise exception 'POLL_EXPIRED';
  end if;

  if v_poll.status <> 'open' then
    raise exception 'POLL_CLOSED';
  end if;

  select group_id into v_place_group_id
  from public.group_places
  where id = p_place_id;

  if v_place_group_id is null or v_place_group_id <> v_poll.group_id then
    raise exception 'INVALID_PLACE_FOR_GROUP';
  end if;

  select coalesce(max(nomination_order), 0) + 1 into v_next_order
  from public.poll_nominations
  where poll_id = p_poll_id;

  insert into public.poll_nominations (poll_id, group_id, place_id, nominated_by, nomination_order)
  values (p_poll_id, v_poll.group_id, p_place_id, v_user_id, v_next_order)
  on conflict (poll_id, place_id) do nothing;

  select * into v_nom
  from public.poll_nominations
  where poll_id = p_poll_id
    and place_id = p_place_id;

  return v_nom;
end;
$$;

-- 2.7 rpc_set_vote
drop function if exists public.rpc_set_vote(uuid, boolean);
drop function if exists public.rpc_set_vote(uuid, boolean, uuid);

create function public.rpc_set_vote(
  p_nomination_id uuid,
  p_selected boolean,
  p_user_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := app_private.resolve_rpc_actor(p_user_id);
  v_nom public.poll_nominations;
  v_poll public.daily_polls;
begin
  if v_user_id is null then
    raise exception 'UNAUTHORIZED';
  end if;

  select * into v_nom
  from public.poll_nominations
  where id = p_nomination_id;

  if not found then
    raise exception 'NOMINATION_NOT_FOUND';
  end if;

  select * into v_poll
  from public.daily_polls
  where id = v_nom.poll_id
  for share;

  if not app_private.is_group_member_user(v_poll.group_id, v_user_id) then
    raise exception 'FORBIDDEN';
  end if;

  if v_poll.expires_at <= now() then
    raise exception 'POLL_EXPIRED';
  end if;

  if v_poll.status <> 'open' then
    raise exception 'POLL_CLOSED';
  end if;

  if p_selected then
    insert into public.poll_votes (poll_id, nomination_id, group_id, user_id)
    values (v_poll.id, p_nomination_id, v_poll.group_id, v_user_id)
    on conflict (nomination_id, user_id) do nothing;
  else
    delete from public.poll_votes
    where nomination_id = p_nomination_id
      and user_id = v_user_id;
  end if;

  return jsonb_build_object('ok', true, 'nominationId', p_nomination_id, 'selected', p_selected);
end;
$$;

-- 2.8 rpc_finalize_poll
drop function if exists public.rpc_finalize_poll(uuid, uuid);
drop function if exists public.rpc_finalize_poll(uuid, uuid, uuid);

create function public.rpc_finalize_poll(
  p_poll_id uuid,
  p_manual_nomination_id uuid default null,
  p_user_id uuid default null
)
returns public.daily_polls
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := app_private.resolve_rpc_actor(p_user_id);
  v_poll public.daily_polls;
  v_winner record;
  v_total_votes integer;
  v_mode text;
begin
  if v_user_id is null then
    raise exception 'UNAUTHORIZED';
  end if;

  select * into v_poll
  from public.daily_polls
  where id = p_poll_id
  for update;

  if not found then
    raise exception 'POLL_NOT_FOUND';
  end if;

  if not app_private.is_group_owner_user(v_poll.group_id, v_user_id) then
    raise exception 'FORBIDDEN_OWNER_ONLY';
  end if;

  if v_poll.status = 'finalized' then
    return v_poll;
  end if;

  if v_poll.expires_at <= now() then
    update public.daily_polls set status = 'expired' where id = v_poll.id;
    raise exception 'POLL_EXPIRED';
  end if;

  if v_poll.status <> 'open' then
    raise exception 'POLL_CLOSED';
  end if;

  select count(*) into v_total_votes
  from public.poll_votes
  where poll_id = p_poll_id;

  if v_total_votes > 0 then
    v_mode := 'top_voted';
    select
      pn.id as nomination_id,
      pn.place_id,
      count(pv.id) as vote_count,
      max(lv.visited_date) as last_visited_date,
      pn.nomination_order
    into v_winner
    from public.poll_nominations pn
    left join public.poll_votes pv on pv.nomination_id = pn.id
    left join public.place_visits lv on lv.place_id = pn.place_id and lv.group_id = v_poll.group_id
    where pn.poll_id = p_poll_id
    group by pn.id, pn.place_id, pn.nomination_order
    order by
      count(pv.id) desc,
      max(lv.visited_date) asc nulls first,
      pn.nomination_order asc
    limit 1;
  else
    if p_manual_nomination_id is null then
      raise exception 'MANUAL_SELECTION_REQUIRED';
    end if;
    v_mode := 'manual_no_votes';
    select pn.id as nomination_id, pn.place_id
    into v_winner
    from public.poll_nominations pn
    where pn.id = p_manual_nomination_id
      and pn.poll_id = p_poll_id;

    if not found then
      raise exception 'NOMINATION_NOT_FOUND';
    end if;
  end if;

  if v_winner.nomination_id is null then
    raise exception 'NO_NOMINATIONS';
  end if;

  update public.daily_polls
  set
    status = 'finalized',
    winning_nomination_id = v_winner.nomination_id,
    winning_place_id = v_winner.place_id,
    finalized_mode = v_mode,
    finalized_by = v_user_id,
    finalized_at = now()
  where id = p_poll_id
  returning * into v_poll;

  return v_poll;
end;
$$;

-- 2.9 rpc_confirm_visit
drop function if exists public.rpc_confirm_visit(uuid);
drop function if exists public.rpc_confirm_visit(uuid, uuid);

create function public.rpc_confirm_visit(
  p_poll_id uuid,
  p_user_id uuid default null
)
returns public.place_visits
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := app_private.resolve_rpc_actor(p_user_id);
  v_poll public.daily_polls;
  v_visit public.place_visits;
begin
  if v_user_id is null then
    raise exception 'UNAUTHORIZED';
  end if;

  select * into v_poll
  from public.daily_polls
  where id = p_poll_id
  for update;

  if not found then
    raise exception 'POLL_NOT_FOUND';
  end if;

  if not app_private.is_group_owner_user(v_poll.group_id, v_user_id) then
    raise exception 'FORBIDDEN_OWNER_ONLY';
  end if;

  if v_poll.status <> 'finalized' or v_poll.winning_place_id is null then
    raise exception 'POLL_NOT_FINALIZED';
  end if;

  insert into public.place_visits (group_id, place_id, poll_id, visited_date, confirmed_by)
  values (v_poll.group_id, v_poll.winning_place_id, v_poll.id, v_poll.poll_date, v_user_id)
  on conflict (poll_id) do nothing;

  select * into v_visit
  from public.place_visits
  where poll_id = v_poll.id;

  return v_visit;
end;
$$;

-- 2.10 rpc_set_group_password
drop function if exists public.rpc_set_group_password(uuid, text);
drop function if exists public.rpc_set_group_password(uuid, text, uuid);

create function public.rpc_set_group_password(
  p_group_id uuid,
  p_password_hash text,
  p_user_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := app_private.resolve_rpc_actor(p_user_id);
  v_hash text := nullif(trim(coalesce(p_password_hash, '')), '');
begin
  if v_user_id is null then
    raise exception 'UNAUTHORIZED';
  end if;

  if not app_private.is_group_owner_user(p_group_id, v_user_id) then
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

-- 2.11 rpc_public_profiles
drop function if exists public.rpc_public_profiles(uuid[]);
drop function if exists public.rpc_public_profiles(uuid[], uuid);

create function public.rpc_public_profiles(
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
    p.display_name,
    p.avatar_key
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

-- 2.12 rpc_list_lobby_groups
drop function if exists public.rpc_list_lobby_groups(
  boolean,
  text,
  text,
  text,
  timestamptz,
  uuid,
  integer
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

create function public.rpc_list_lobby_groups(
  p_show_expired boolean default false,
  p_session_type text default null,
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
  with viewer as (
    select app_private.resolve_rpc_actor(p_viewer_id) as uid
  )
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

-- 2.13 rpc_get_lobby_group
drop function if exists public.rpc_get_lobby_group(uuid);
drop function if exists public.rpc_get_lobby_group(uuid, uuid);

create function public.rpc_get_lobby_group(
  p_group_id uuid,
  p_viewer_id uuid default null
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
  with viewer as (
    select app_private.resolve_rpc_actor(p_viewer_id) as uid
  )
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

-- 3. Cấp quyền chuyển tiếp (zero-downtime): giữ quyền cũ + mở thêm cho `service_role`

-- 10 RPC cần đăng nhập
revoke all on function public.rpc_create_group(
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
) from public, anon;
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
  text,
  uuid
) to authenticated, service_role;

revoke all on function public.rpc_join_group_by_invite(text, uuid) from public, anon;
grant execute on function public.rpc_join_group_by_invite(text, uuid) to authenticated, service_role;

revoke all on function public.rpc_join_public_group(uuid, uuid) from public, anon;
grant execute on function public.rpc_join_public_group(uuid, uuid) to authenticated, service_role;

revoke all on function public.rpc_expire_stale_polls(uuid, uuid) from public, anon;
grant execute on function public.rpc_expire_stale_polls(uuid, uuid) to authenticated, service_role;

revoke all on function public.rpc_open_daily_poll(uuid, uuid) from public, anon;
grant execute on function public.rpc_open_daily_poll(uuid, uuid) to authenticated, service_role;

revoke all on function public.rpc_nominate_place(uuid, uuid, uuid) from public, anon;
grant execute on function public.rpc_nominate_place(uuid, uuid, uuid) to authenticated, service_role;

revoke all on function public.rpc_set_vote(uuid, boolean, uuid) from public, anon;
grant execute on function public.rpc_set_vote(uuid, boolean, uuid) to authenticated, service_role;

revoke all on function public.rpc_finalize_poll(uuid, uuid, uuid) from public, anon;
grant execute on function public.rpc_finalize_poll(uuid, uuid, uuid) to authenticated, service_role;

revoke all on function public.rpc_confirm_visit(uuid, uuid) from public, anon;
grant execute on function public.rpc_confirm_visit(uuid, uuid) to authenticated, service_role;

revoke all on function public.rpc_set_group_password(uuid, text, uuid) from public, anon;
grant execute on function public.rpc_set_group_password(uuid, text, uuid) to authenticated, service_role;

-- 5 RPC đọc sảnh/lời mời
revoke all on function public.rpc_preview_invite(text) from public;
grant execute on function public.rpc_preview_invite(text) to anon, authenticated, service_role;

revoke all on function public.rpc_lobby_room_stats(uuid[]) from public;
grant execute on function public.rpc_lobby_room_stats(uuid[]) to anon, authenticated, service_role;

revoke all on function public.rpc_public_profiles(uuid[], uuid) from public;
grant execute on function public.rpc_public_profiles(uuid[], uuid) to anon, authenticated, service_role;

revoke all on function public.rpc_list_lobby_groups(
  boolean,
  text,
  text,
  text,
  timestamptz,
  uuid,
  integer,
  uuid
) from public;
grant execute on function public.rpc_list_lobby_groups(
  boolean,
  text,
  text,
  text,
  timestamptz,
  uuid,
  integer,
  uuid
) to anon, authenticated, service_role;

revoke all on function public.rpc_get_lobby_group(uuid, uuid) from public;
grant execute on function public.rpc_get_lobby_group(uuid, uuid) to anon, authenticated, service_role;

commit;

notify pgrst, 'reload schema';


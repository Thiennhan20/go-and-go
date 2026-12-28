-- ============================================================================
-- Đi Đâu Đây - Migration 0022: Transactional Integrity, Invite Rotation & R2 Outbox
-- Chạy SAU khi đã áp dụng 0019, 0020 và 0021.
--
-- Nội dung:
--   1. profiles.hard_deleting_at + bảo vệ trong trigger protect_profile_sensitive_columns (BUG 01).
--   2. r2_cleanup_queue hỗ trợ trạng thái 'exhausted' + RPC rpc_claim_r2_cleanup_jobs
--      (lọc attempts < max_attempts ngay tại SQL, FOR UPDATE SKIP LOCKED) & rpc_r2_cleanup_queue_counts (BUG 07).
--   3. Cập nhật rpc_admin_dashboard_stats phản ánh đúng job exhausted/failed (BUG 07).
--   4. Dọn invite trùng + partial unique index 1 link hoạt động/phòng + rpc_rotate_group_invite (BUG 02).
--   5. Transactional Outbox RPCs (BUG 01 + BUG 08):
--        - rpc_hard_delete_admin_rooms
--        - rpc_hard_delete_admin_photos
--        - rpc_begin_user_hard_delete
--        - rpc_restore_admin_user
-- (Giữ nguyên toàn bộ bảng/cột lịch sử và migration 0001-0021.)
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Cột khóa 2 pha khi xóa vĩnh viễn tài khoản (BUG 01)
-- ----------------------------------------------------------------------------
alter table public.profiles
  add column if not exists hard_deleting_at timestamptz;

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
      new.hard_deleting_at := null;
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
        or new.hard_deleting_at is distinct from old.hard_deleting_at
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

-- ----------------------------------------------------------------------------
-- 2. R2 Cleanup Queue: trạng thái 'exhausted' & claim nguyên tử (BUG 07)
-- ----------------------------------------------------------------------------
do $$
declare
  v_conname text;
begin
  for v_conname in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'r2_cleanup_queue'
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%status%'
  loop
    execute format('alter table public.r2_cleanup_queue drop constraint if exists %I', v_conname);
  end loop;
end;
$$;

alter table public.r2_cleanup_queue
  add constraint r2_cleanup_queue_status_check
  check (status in ('queued', 'processing', 'completed', 'failed', 'exhausted'));

update public.r2_cleanup_queue
set status = 'exhausted',
    updated_at = now()
where status in ('queued', 'failed')
  and attempts >= max_attempts;

drop index if exists public.idx_r2_cleanup_queue_due;
create index idx_r2_cleanup_queue_due
  on public.r2_cleanup_queue (next_retry_at asc)
  where status in ('queued', 'failed');

create or replace function public.rpc_claim_r2_cleanup_jobs(
  p_batch_size integer default 40,
  p_stale_minutes integer default 5
)
returns table (
  id uuid,
  object_key text,
  attempts integer,
  max_attempts integer,
  status text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_batch_size, 40), 1), 100);
  v_stale_interval interval := make_interval(mins => greatest(coalesce(p_stale_minutes, 5), 1));
begin
  -- A. Giải phóng các job bị treo ở trạng thái processing do Worker timeout
  update public.r2_cleanup_queue q
  set status = case when q.attempts >= q.max_attempts then 'exhausted' else 'failed' end,
      next_retry_at = now(),
      updated_at = now()
  where q.status = 'processing'
    and q.updated_at < now() - v_stale_interval;

  -- B. Tách dứt khoát các job đã hết số lần retry sang 'exhausted'
  update public.r2_cleanup_queue q
  set status = 'exhausted',
      updated_at = now()
  where q.status in ('queued', 'failed')
    and q.attempts >= q.max_attempts;

  -- C. Claim nguyên tử bằng FOR UPDATE SKIP LOCKED, lọc attempts < max_attempts ngay tại SQL
  return query
  with picked as (
    select q.id
    from public.r2_cleanup_queue q
    where q.status in ('queued', 'failed')
      and q.attempts < q.max_attempts
      and q.next_retry_at <= now()
    order by q.next_retry_at asc, q.id asc
    limit v_limit
    for update skip locked
  )
  update public.r2_cleanup_queue q
  set status = 'processing',
      updated_at = now()
  from picked p
  where q.id = p.id
  returning q.id, q.object_key, q.attempts, q.max_attempts, q.status;
end;
$$;

revoke all on function public.rpc_claim_r2_cleanup_jobs(integer, integer) from public, anon, authenticated;
grant execute on function public.rpc_claim_r2_cleanup_jobs(integer, integer) to service_role;

create or replace function public.rpc_r2_cleanup_queue_counts()
returns table (
  retryable_count bigint,
  exhausted_count bigint,
  processing_count bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    (
      select count(*)::bigint
      from public.r2_cleanup_queue q
      where q.status in ('queued', 'failed')
        and q.attempts < q.max_attempts
    ) as retryable_count,
    (
      select count(*)::bigint
      from public.r2_cleanup_queue q
      where q.status = 'exhausted'
        or (q.status in ('queued', 'failed') and q.attempts >= q.max_attempts)
    ) as exhausted_count,
    (
      select count(*)::bigint
      from public.r2_cleanup_queue q
      where q.status = 'processing'
    ) as processing_count;
$$;

revoke all on function public.rpc_r2_cleanup_queue_counts() from public, anon, authenticated;
grant execute on function public.rpc_r2_cleanup_queue_counts() to service_role;

-- ----------------------------------------------------------------------------
-- 3. Cập nhật rpc_admin_dashboard_stats phản ánh đúng job exhausted/failed
-- ----------------------------------------------------------------------------
create or replace function public.rpc_admin_dashboard_stats()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with bounds as (
    select
      now() as now_ts,
      now() - interval '24 hours' as since_24h,
      now() - interval '7 days' as since_7d
  )
  select jsonb_build_object(
    'total_users', (select count(*)::bigint from public.profiles p where p.deleted_at is null),
    'banned_users', (
      select count(*)::bigint
      from public.profiles p, bounds b
      where p.deleted_at is null
        and p.banned_until is not null
        and p.banned_until > b.now_ts
    ),
    'total_rooms', (select count(*)::bigint from public.groups g where g.deleted_at is null),
    'active_rooms', (
      select count(*)::bigint
      from public.groups g, bounds b
      where g.deleted_at is null
        and g.expires_at > b.now_ts
    ),
    'total_photos', (
      select count(*)::bigint
      from public.lunch_photos lp
      join public.groups g on g.id = lp.group_id
      where lp.deleted_at is null
        and g.deleted_at is null
    ),
    'total_comments', (
      select count(*)::bigint
      from public.room_comments rc
      join public.groups g on g.id = rc.group_id
      where rc.deleted_at is null
        and g.deleted_at is null
    ),
    'total_photo_bytes', (
      select coalesce(sum(lp.size_bytes), 0)::bigint
      from public.lunch_photos lp
      join public.groups g on g.id = lp.group_id
      where lp.deleted_at is null
        and g.deleted_at is null
    ),
    'new_users_24h', (
      select count(*)::bigint
      from public.profiles p, bounds b
      where p.deleted_at is null and p.created_at >= b.since_24h
    ),
    'new_users_7d', (
      select count(*)::bigint
      from public.profiles p, bounds b
      where p.deleted_at is null and p.created_at >= b.since_7d
    ),
    'new_rooms_24h', (
      select count(*)::bigint
      from public.groups g, bounds b
      where g.deleted_at is null and g.created_at >= b.since_24h
    ),
    'new_rooms_7d', (
      select count(*)::bigint
      from public.groups g, bounds b
      where g.deleted_at is null and g.created_at >= b.since_7d
    ),
    'new_photos_24h', (
      select count(*)::bigint
      from public.lunch_photos lp
      join public.groups g on g.id = lp.group_id, bounds b
      where lp.deleted_at is null and g.deleted_at is null and lp.created_at >= b.since_24h
    ),
    'new_photos_7d', (
      select count(*)::bigint
      from public.lunch_photos lp
      join public.groups g on g.id = lp.group_id, bounds b
      where lp.deleted_at is null and g.deleted_at is null and lp.created_at >= b.since_7d
    ),
    'trash_users', (select count(*)::bigint from public.profiles p where p.deleted_at is not null),
    'trash_rooms', (select count(*)::bigint from public.groups g where g.deleted_at is not null),
    'trash_photos', (select count(*)::bigint from public.lunch_photos lp where lp.deleted_at is not null),
    'trash_comments', (select count(*)::bigint from public.room_comments rc where rc.deleted_at is not null),
    'trash_photo_bytes', (
      select coalesce(sum(lp.size_bytes), 0)::bigint
      from public.lunch_photos lp
      left join public.groups g on g.id = lp.group_id
      where lp.deleted_at is not null or g.deleted_at is not null
    ),
    'r2_cleanup_queued', (
      select count(*)::bigint
      from public.r2_cleanup_queue q
      where q.status in ('queued', 'processing')
        and q.attempts < q.max_attempts
    ),
    'r2_cleanup_failed', (
      select count(*)::bigint
      from public.r2_cleanup_queue q
      where q.status in ('failed', 'exhausted')
        or (q.status = 'queued' and q.attempts >= q.max_attempts)
    )
  );
$$;

revoke all on function public.rpc_admin_dashboard_stats() from public, anon, authenticated;
grant execute on function public.rpc_admin_dashboard_stats() to service_role;

-- ----------------------------------------------------------------------------
-- 4. Rotate link mời nguyên tử & ràng buộc tối đa 1 link hoạt động/phòng (BUG 02)
-- ----------------------------------------------------------------------------
with ranked_invites as (
  select
    gi.id,
    row_number() over (
      partition by gi.group_id
      order by gi.created_at desc, gi.id desc
    ) as rn
  from public.group_invites gi
  where gi.revoked_at is null
)
update public.group_invites gi
set revoked_at = now()
from ranked_invites ri
where gi.id = ri.id
  and ri.rn > 1;

create unique index if not exists idx_group_invites_one_active_per_group
  on public.group_invites (group_id)
  where revoked_at is null;

create or replace function public.rpc_rotate_group_invite(
  p_group_id uuid,
  p_actor_user_id uuid,
  p_token text,
  p_ttl_seconds integer default 31536000,
  p_require_owner boolean default true
)
returns table (
  id uuid,
  group_id uuid,
  token text,
  created_by uuid,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_group public.groups%rowtype;
  v_is_owner boolean := false;
  v_clean_token text := trim(coalesce(p_token, ''));
  v_ttl_secs integer := greatest(60, coalesce(p_ttl_seconds, 31536000));
begin
  if p_group_id is null or p_actor_user_id is null or v_clean_token = '' then
    raise exception 'INVALID_INVITE_PARAMS';
  end if;

  -- Serialize thao tác đổi link trên cùng phòng
  select *
  into v_group
  from public.groups g
  where g.id = p_group_id
  for update;

  if not found then
    raise exception 'GROUP_NOT_FOUND';
  end if;

  if v_group.deleted_at is not null then
    raise exception 'GROUP_DELETED';
  end if;

  if p_require_owner then
    select exists (
      select 1
      from public.group_members gm
      where gm.group_id = p_group_id
        and gm.user_id = p_actor_user_id
        and gm.role = 'owner'
    ) into v_is_owner;

    if not v_is_owner then
      raise exception 'FORBIDDEN_OWNER_ONLY';
    end if;
  end if;

  update public.group_invites gi
  set revoked_at = now()
  where gi.group_id = p_group_id
    and gi.revoked_at is null;

  return query
  insert into public.group_invites (group_id, token, created_by, expires_at)
  values (
    p_group_id,
    v_clean_token,
    p_actor_user_id,
    now() + make_interval(secs => v_ttl_secs)
  )
  returning
    public.group_invites.id,
    public.group_invites.group_id,
    public.group_invites.token,
    public.group_invites.created_by,
    public.group_invites.expires_at,
    public.group_invites.revoked_at,
    public.group_invites.created_at;
end;
$$;

revoke all on function public.rpc_rotate_group_invite(uuid, uuid, text, integer, boolean) from public, anon, authenticated;
grant execute on function public.rpc_rotate_group_invite(uuid, uuid, text, integer, boolean) to service_role;

-- ----------------------------------------------------------------------------
-- 5. Transactional Outbox RPCs (BUG 01 + BUG 08)
-- ----------------------------------------------------------------------------
create or replace function public.rpc_hard_delete_admin_rooms(
  p_group_ids uuid[],
  p_cutoff timestamptz default null
)
returns table (
  deleted_group_ids uuid[],
  deleted_names text[],
  has_public boolean,
  queued_r2_keys integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_locked_ids uuid[] := '{}'::uuid[];
  v_deleted_names text[] := '{}'::text[];
  v_has_public boolean := false;
  v_keys text[] := '{}'::text[];
  v_queued integer := 0;
begin
  if p_group_ids is null or array_length(p_group_ids, 1) is null then
    return query select v_locked_ids, v_deleted_names, false, 0;
    return;
  end if;

  with locked as (
    select g.id, g.name, g.visibility, g.cover_storage_path
    from public.groups g
    where g.id = any(p_group_ids)
      and g.deleted_at is not null
      and (p_cutoff is null or g.deleted_at <= p_cutoff)
    order by g.id
    for update
  )
  select
    coalesce(array_agg(l.id order by l.id), '{}'::uuid[]),
    coalesce(array_agg(l.name order by l.id), '{}'::text[]),
    coalesce(bool_or(l.visibility <> 'private'), false)
  into v_locked_ids, v_deleted_names, v_has_public
  from locked l;

  if array_length(v_locked_ids, 1) is null then
    return query select '{}'::uuid[], '{}'::text[], false, 0;
    return;
  end if;

  select coalesce(array_agg(distinct k), '{}'::text[])
  into v_keys
  from (
    select g.cover_storage_path as k
    from public.groups g
    where g.id = any(v_locked_ids)
      and g.cover_storage_path is not null
      and g.cover_storage_path <> ''
    union
    select lp.storage_path as k
    from public.lunch_photos lp
    where lp.group_id = any(v_locked_ids)
      and lp.storage_path is not null
      and lp.storage_path <> ''
    union
    select lp.thumbnail_storage_path as k
    from public.lunch_photos lp
    where lp.group_id = any(v_locked_ids)
      and lp.thumbnail_storage_path is not null
      and lp.thumbnail_storage_path <> ''
  ) s;

  if array_length(v_keys, 1) is not null then
    insert into public.r2_cleanup_queue (
      object_key,
      reason,
      status,
      attempts,
      last_error,
      next_retry_at,
      processed_at,
      updated_at
    )
    select
      k,
      'room_hard_delete',
      'queued',
      0,
      null,
      now(),
      null,
      now()
    from unnest(v_keys) as k
    on conflict (object_key) do update set
      status = 'queued',
      attempts = 0,
      last_error = null,
      next_retry_at = now(),
      processed_at = null,
      updated_at = now();

    v_queued := array_length(v_keys, 1);
  end if;

  delete from public.groups g
  where g.id = any(v_locked_ids)
    and g.deleted_at is not null;

  return query select v_locked_ids, v_deleted_names, v_has_public, v_queued;
end;
$$;

revoke all on function public.rpc_hard_delete_admin_rooms(uuid[], timestamptz) from public, anon, authenticated;
grant execute on function public.rpc_hard_delete_admin_rooms(uuid[], timestamptz) to service_role;

create or replace function public.rpc_hard_delete_admin_photos(
  p_photo_ids uuid[]
)
returns table (
  deleted_photo_ids uuid[],
  affected_group_ids uuid[],
  queued_r2_keys integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_locked_ids uuid[] := '{}'::uuid[];
  v_group_ids uuid[] := '{}'::uuid[];
  v_keys text[] := '{}'::text[];
  v_queued integer := 0;
begin
  if p_photo_ids is null or array_length(p_photo_ids, 1) is null then
    return query select v_locked_ids, v_group_ids, 0;
    return;
  end if;

  with locked as (
    select lp.id, lp.group_id
    from public.lunch_photos lp
    where lp.id = any(p_photo_ids)
      and lp.deleted_at is not null
    order by lp.id
    for update
  )
  select
    coalesce(array_agg(l.id order by l.id), '{}'::uuid[]),
    coalesce(array_agg(distinct l.group_id), '{}'::uuid[])
  into v_locked_ids, v_group_ids
  from locked l;

  if array_length(v_locked_ids, 1) is null then
    return query select '{}'::uuid[], '{}'::uuid[], 0;
    return;
  end if;

  select coalesce(array_agg(distinct k), '{}'::text[])
  into v_keys
  from (
    select lp.storage_path as k
    from public.lunch_photos lp
    where lp.id = any(v_locked_ids)
      and lp.storage_path is not null
      and lp.storage_path <> ''
    union
    select lp.thumbnail_storage_path as k
    from public.lunch_photos lp
    where lp.id = any(v_locked_ids)
      and lp.thumbnail_storage_path is not null
      and lp.thumbnail_storage_path <> ''
  ) s;

  if array_length(v_keys, 1) is not null then
    insert into public.r2_cleanup_queue (
      object_key,
      reason,
      status,
      attempts,
      last_error,
      next_retry_at,
      processed_at,
      updated_at
    )
    select
      k,
      'photo_hard_delete',
      'queued',
      0,
      null,
      now(),
      null,
      now()
    from unnest(v_keys) as k
    on conflict (object_key) do update set
      status = 'queued',
      attempts = 0,
      last_error = null,
      next_retry_at = now(),
      processed_at = null,
      updated_at = now();

    v_queued := array_length(v_keys, 1);
  end if;

  delete from public.lunch_photos lp
  where lp.id = any(v_locked_ids)
    and lp.deleted_at is not null;

  return query select v_locked_ids, v_group_ids, v_queued;
end;
$$;

revoke all on function public.rpc_hard_delete_admin_photos(uuid[]) from public, anon, authenticated;
grant execute on function public.rpc_hard_delete_admin_photos(uuid[]) to service_role;

create or replace function public.rpc_begin_user_hard_delete(
  p_user_id uuid,
  p_delete_owned_rooms boolean default false,
  p_stale_minutes integer default 10
)
returns table (
  email text,
  display_name text,
  deleted_group_ids uuid[],
  queued_r2_keys integer,
  was_retry boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile public.profiles%rowtype;
  v_stale_interval interval := make_interval(mins => greatest(coalesce(p_stale_minutes, 10), 1));
  v_active_room_count integer := 0;
  v_trashed_group_ids uuid[] := '{}'::uuid[];
  v_keys text[] := '{}'::text[];
  v_queued integer := 0;
  v_was_retry boolean := false;
begin
  if p_user_id is null then
    raise exception 'INVALID_USER_ID';
  end if;

  -- Khóa dòng profiles trước để serialize toàn bộ hard delete & restore trên user này
  select *
  into v_profile
  from public.profiles p
  where p.id = p_user_id
  for update;

  if not found then
    raise exception 'USER_NOT_FOUND';
  end if;

  if v_profile.deleted_at is null then
    raise exception 'USER_NOT_IN_TRASH';
  end if;

  if v_profile.hard_deleting_at is not null then
    if v_profile.hard_deleting_at > now() - v_stale_interval then
      raise exception 'USER_HARD_DELETE_IN_PROGRESS';
    end if;
    -- Lần trước bị lỗi ở bước Supabase Auth: cho phép thử lại idempotent
    v_was_retry := true;
  end if;

  -- Khóa toàn bộ phòng đang do user sở hữu (kể cả vừa được chuyển chủ hoặc khôi phục)
  perform 1
  from public.groups g
  where g.created_by = p_user_id
  order by g.id
  for update;

  select count(*)::integer
  into v_active_room_count
  from public.groups g
  where g.created_by = p_user_id
    and g.deleted_at is null;

  if v_active_room_count > 0 then
    raise exception 'USER_HAS_ACTIVE_ROOMS';
  end if;

  select coalesce(array_agg(g.id order by g.id), '{}'::uuid[])
  into v_trashed_group_ids
  from public.groups g
  where g.created_by = p_user_id
    and g.deleted_at is not null;

  if coalesce(array_length(v_trashed_group_ids, 1), 0) > 0 and not coalesce(p_delete_owned_rooms, false) then
    raise exception 'USER_OWNS_ROOMS';
  end if;

  -- Thu thập TOÀN BỘ key R2 cần dọn ngay trong cùng transaction
  select coalesce(array_agg(distinct k), '{}'::text[])
  into v_keys
  from (
    select v_profile.avatar_key as k
    where v_profile.avatar_key is not null and v_profile.avatar_key <> ''
    union
    select v_profile.default_avatar_key as k
    where v_profile.default_avatar_key is not null and v_profile.default_avatar_key <> ''
    union
    select lp.storage_path as k
    from public.lunch_photos lp
    where lp.uploaded_by = p_user_id
      and lp.storage_path is not null
      and lp.storage_path <> ''
    union
    select lp.thumbnail_storage_path as k
    from public.lunch_photos lp
    where lp.uploaded_by = p_user_id
      and lp.thumbnail_storage_path is not null
      and lp.thumbnail_storage_path <> ''
    union
    select g.cover_storage_path as k
    from public.groups g
    where g.id = any(v_trashed_group_ids)
      and g.cover_storage_path is not null
      and g.cover_storage_path <> ''
    union
    select lp.storage_path as k
    from public.lunch_photos lp
    where lp.group_id = any(v_trashed_group_ids)
      and lp.storage_path is not null
      and lp.storage_path <> ''
    union
    select lp.thumbnail_storage_path as k
    from public.lunch_photos lp
    where lp.group_id = any(v_trashed_group_ids)
      and lp.thumbnail_storage_path is not null
      and lp.thumbnail_storage_path <> ''
  ) s;

  if array_length(v_keys, 1) is not null then
    insert into public.r2_cleanup_queue (
      object_key,
      reason,
      status,
      attempts,
      last_error,
      next_retry_at,
      processed_at,
      updated_at
    )
    select
      k,
      'user_hard_delete',
      'queued',
      0,
      null,
      now(),
      null,
      now()
    from unnest(v_keys) as k
    on conflict (object_key) do update set
      status = 'queued',
      attempts = 0,
      last_error = null,
      next_retry_at = now(),
      processed_at = null,
      updated_at = now();

    v_queued := array_length(v_keys, 1);
  end if;

  if array_length(v_trashed_group_ids, 1) is not null then
    delete from public.groups g
    where g.id = any(v_trashed_group_ids)
      and g.created_by = p_user_id
      and g.deleted_at is not null;
  end if;

  -- Đánh dấu pha xóa Auth đang tiến hành (chặn restore khi bước Auth chưa hoàn tất)
  update public.profiles p
  set hard_deleting_at = now(),
      updated_at = now()
  where p.id = p_user_id;

  return query select v_profile.email, v_profile.display_name, v_trashed_group_ids, v_queued, v_was_retry;
end;
$$;

revoke all on function public.rpc_begin_user_hard_delete(uuid, boolean, integer) from public, anon, authenticated;
grant execute on function public.rpc_begin_user_hard_delete(uuid, boolean, integer) to service_role;

create or replace function public.rpc_restore_admin_user(
  p_user_id uuid,
  p_restore_owned_rooms boolean default false
)
returns table (
  email text,
  display_name text,
  banned_until timestamptz,
  ban_reason text,
  restored_group_ids uuid[],
  restored_has_public boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile public.profiles%rowtype;
  v_restored_ids uuid[] := '{}'::uuid[];
  v_has_public boolean := false;
begin
  if p_user_id is null then
    raise exception 'INVALID_USER_ID';
  end if;

  select *
  into v_profile
  from public.profiles p
  where p.id = p_user_id
  for update;

  if not found then
    raise exception 'USER_NOT_FOUND';
  end if;

  if v_profile.hard_deleting_at is not null then
    raise exception 'USER_HARD_DELETE_IN_PROGRESS';
  end if;

  if v_profile.deleted_at is null then
    raise exception 'USER_NOT_DELETED';
  end if;

  -- Bảo toàn tuyệt đối banned_until / ban_reason / banned_by cũ
  update public.profiles p
  set deleted_at = null,
      deleted_by = null,
      updated_at = now()
  where p.id = p_user_id;

  if coalesce(p_restore_owned_rooms, false) then
    with target_groups as (
      select g.id, g.visibility
      from public.groups g
      where g.created_by = p_user_id
        and g.deleted_with_user_id = p_user_id
        and g.deleted_at is not null
      order by g.id
      for update
    ),
    updated_groups as (
      update public.groups g
      set deleted_at = null,
          deleted_by = null,
          deleted_with_user_id = null,
          updated_at = now()
      from target_groups tg
      where g.id = tg.id
      returning g.id, g.visibility
    )
    select
      coalesce(array_agg(ug.id order by ug.id), '{}'::uuid[]),
      coalesce(bool_or(ug.visibility <> 'private'), false)
    into v_restored_ids, v_has_public
    from updated_groups ug;
  end if;

  return query select
    v_profile.email,
    v_profile.display_name,
    v_profile.banned_until,
    v_profile.ban_reason,
    v_restored_ids,
    v_has_public;
end;
$$;

revoke all on function public.rpc_restore_admin_user(uuid, boolean) from public, anon, authenticated;
grant execute on function public.rpc_restore_admin_user(uuid, boolean) to service_role;

commit;

notify pgrst, 'reload schema';


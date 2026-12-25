-- ============================================================================
-- Đi Đâu Đây - Migration 0021: Toàn vẹn dữ liệu, Realtime, R2 Queue & Admin RPCs
-- Chạy SAU khi đã áp dụng 0019_soft_delete_and_trash.sql và
-- 0020_simplify_rooms_and_open_member_interaction.sql.
--
-- Nội dung:
--   1. Phân biệt phòng bị xóa mềm kèm tài khoản (groups.deleted_with_user_id).
--   2. Bảng pending_photo_uploads (vòng đời ticket upload trực tiếp lên R2).
--   3. Bảng r2_cleanup_queue (hàng đợi dọn object R2 bền vững, có retry).
--   4. Ràng buộc duy nhất 1 chủ phòng + RPC rpc_transfer_room_owner (atomic).
--   5. Realtime: thêm groups vào publication & REPLICA IDENTITY FULL.
--   6. Bổ sung 5 index tối ưu truy vấn & dọn index trùng trên room_comments.
--   7. Admin RPCs: rpc_admin_dashboard_stats, rpc_admin_list_rooms,
--      rpc_admin_user_counts.
-- (Giữ nguyên toàn bộ bảng/cột poll lịch sử và migration cũ.)
-- ============================================================================

begin;

-- 1. Cột phân biệt phòng bị xóa cùng chủ phòng
alter table public.groups
  add column if not exists deleted_with_user_id uuid references auth.users (id) on delete set null;

create index if not exists idx_groups_deleted_with_user
  on public.groups (deleted_with_user_id)
  where deleted_with_user_id is not null;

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
      new.deleted_with_user_id := null;
      return new;
    end if;

    if tg_op = 'UPDATE' then
      if (
        new.deleted_at is distinct from old.deleted_at
        or new.deleted_by is distinct from old.deleted_by
        or new.deleted_with_user_id is distinct from old.deleted_with_user_id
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

-- 2. Bảng theo dõi ticket upload ảnh trực tiếp lên R2
create table if not exists public.pending_photo_uploads (
  photo_id uuid primary key,
  group_id uuid not null references public.groups (id) on delete cascade,
  uploaded_by uuid not null references auth.users (id) on delete cascade,
  object_key text not null,
  thumb_key text,
  expected_size_bytes integer not null check (expected_size_bytes > 0),
  expected_thumb_size_bytes integer check (expected_thumb_size_bytes is null or expected_thumb_size_bytes > 0),
  status text not null default 'pending' check (status in ('pending', 'committed', 'aborted', 'expired')),
  expires_at timestamptz not null,
  committed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_pending_photo_uploads_cleanup
  on public.pending_photo_uploads (status, expires_at);

create index if not exists idx_pending_photo_uploads_group
  on public.pending_photo_uploads (group_id);

alter table public.pending_photo_uploads enable row level security;

-- Chỉ service_role truy cập
revoke all on table public.pending_photo_uploads from public, anon, authenticated;
grant select, insert, update, delete on table public.pending_photo_uploads to service_role;

-- 3. Bảng hàng đợi dọn file R2 bền vững (có retry + exponential backoff)
create table if not exists public.r2_cleanup_queue (
  id uuid primary key default gen_random_uuid(),
  object_key text not null unique,
  reason text not null default 'hard_delete',
  status text not null default 'queued' check (status in ('queued', 'processing', 'completed', 'failed')),
  attempts integer not null default 0,
  max_attempts integer not null default 6,
  last_error text,
  next_retry_at timestamptz not null default now(),
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_r2_cleanup_queue_due
  on public.r2_cleanup_queue (next_retry_at asc)
  where status in ('queued', 'failed');

create index if not exists idx_r2_cleanup_queue_processing
  on public.r2_cleanup_queue (updated_at asc)
  where status = 'processing';

alter table public.r2_cleanup_queue enable row level security;

revoke all on table public.r2_cleanup_queue from public, anon, authenticated;
grant select, insert, update, delete on table public.r2_cleanup_queue to service_role;

-- 4. Chuẩn hóa chủ phòng hiện có & ràng buộc tối đa 1 owner / phòng
do $$
begin
  -- Hạ các row owner trùng xuống member, ưu tiên giữ row khớp groups.created_by rồi đến joined_at sớm nhất
  with ranked_owners as (
    select
      gm.id,
      gm.group_id,
      gm.user_id,
      row_number() over (
        partition by gm.group_id
        order by
          case when gm.user_id = g.created_by then 0 else 1 end asc,
          gm.joined_at asc,
          gm.id asc
      ) as rn
    from public.group_members gm
    join public.groups g on g.id = gm.group_id
    where gm.role = 'owner'
  )
  update public.group_members gm
  set role = 'member'
  from ranked_owners ro
  where gm.id = ro.id
    and ro.rn > 1;

  -- Đồng bộ groups.created_by khớp với owner duy nhất còn lại trong group_members (nếu có)
  update public.groups g
  set created_by = gm.user_id
  from public.group_members gm
  where gm.group_id = g.id
    and gm.role = 'owner'
    and g.created_by is distinct from gm.user_id;
end;
$$;

create unique index if not exists idx_group_members_single_owner_per_group
  on public.group_members (group_id)
  where role = 'owner';

create or replace function public.rpc_transfer_room_owner(
  p_group_id uuid,
  p_new_owner_user_id uuid
)
returns table (
  previous_owner_id uuid,
  new_owner_id uuid,
  changed boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_group public.groups%rowtype;
  v_target_profile public.profiles%rowtype;
  v_current_owner_id uuid;
  v_is_member boolean := false;
begin
  if p_group_id is null or p_new_owner_user_id is null then
    raise exception 'INVALID_TRANSFER_PARAMS';
  end if;

  -- Khóa dòng groups trước để serialize các thao tác chuyển quyền đồng thời trên cùng phòng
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

  -- Kiểm tra tài khoản nhận quyền
  select *
  into v_target_profile
  from public.profiles p
  where p.id = p_new_owner_user_id;

  if not found then
    raise exception 'TARGET_USER_NOT_FOUND';
  end if;

  if v_target_profile.deleted_at is not null then
    raise exception 'TARGET_USER_DELETED';
  end if;

  if v_target_profile.banned_until is not null and v_target_profile.banned_until > now() then
    raise exception 'TARGET_USER_BANNED';
  end if;

  -- Khóa toàn bộ thành viên phòng
  perform 1
  from public.group_members gm
  where gm.group_id = p_group_id
  for update;

  select exists (
    select 1
    from public.group_members gm
    where gm.group_id = p_group_id
      and gm.user_id = p_new_owner_user_id
  ) into v_is_member;

  if not v_is_member then
    raise exception 'GROUP_MEMBER_NOT_FOUND';
  end if;

  select gm.user_id
  into v_current_owner_id
  from public.group_members gm
  where gm.group_id = p_group_id
    and gm.role = 'owner'
  limit 1;

  if v_current_owner_id = p_new_owner_user_id and v_group.created_by = p_new_owner_user_id then
    return query select v_current_owner_id, p_new_owner_user_id, false;
    return;
  end if;

  -- Hạ owner cũ trước để không vi phạm partial unique index
  update public.group_members gm
  set role = 'member'
  where gm.group_id = p_group_id
    and gm.role = 'owner'
    and gm.user_id is distinct from p_new_owner_user_id;

  update public.group_members gm
  set role = 'owner'
  where gm.group_id = p_group_id
    and gm.user_id = p_new_owner_user_id
    and gm.role is distinct from 'owner';

  update public.groups g
  set created_by = p_new_owner_user_id,
      updated_at = now()
  where g.id = p_group_id;

  return query select coalesce(v_current_owner_id, v_group.created_by), p_new_owner_user_id, true;
end;
$$;

revoke all on function public.rpc_transfer_room_owner(uuid, uuid) from public, anon, authenticated;
grant execute on function public.rpc_transfer_room_owner(uuid, uuid) to service_role;

-- 5. Realtime publication & REPLICA IDENTITY FULL
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1
       from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'groups'
     ) then
    alter publication supabase_realtime add table public.groups;
  end if;
end;
$$;

alter table public.groups replica identity full;
alter table public.group_members replica identity full;
alter table public.lunch_photos replica identity full;
alter table public.photo_likes replica identity full;
alter table public.room_comments replica identity full;

-- 6. Bổ sung 5 index tối ưu truy vấn & gỡ index trùng lặp
create index if not exists idx_group_members_user_joined_id
  on public.group_members (user_id, joined_at desc, id desc);

create index if not exists idx_room_comments_active_created_id
  on public.room_comments (created_at desc, id desc)
  where deleted_at is null;

create index if not exists idx_profiles_active_created_id
  on public.profiles (created_at desc, id desc)
  where deleted_at is null;

create index if not exists idx_groups_active_expires_id
  on public.groups (expires_at asc, id desc)
  where deleted_at is null;

create index if not exists idx_lunch_photos_active_created_id
  on public.lunch_photos (created_at desc, id desc)
  where deleted_at is null;

-- Trùng với idx_room_comments_group_created_id (0006) & idx_room_comments_group_active (0019)
drop index if exists public.idx_room_comments_group_created;

-- 7. Admin RPCs (nhất quán soft-delete, phân trang & sort toàn bộ dữ liệu)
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
    ),
    'r2_cleanup_failed', (
      select count(*)::bigint
      from public.r2_cleanup_queue q
      where q.status = 'failed'
    )
  );
$$;

revoke all on function public.rpc_admin_dashboard_stats() from public, anon, authenticated;
grant execute on function public.rpc_admin_dashboard_stats() to service_role;

create or replace function public.rpc_admin_list_rooms(
  p_status text default 'all',
  p_visibility text default 'all',
  p_query text default null,
  p_sort text default 'newest',
  p_offset integer default 0,
  p_limit integer default 20
)
returns table (
  id uuid,
  name text,
  visibility text,
  has_password boolean,
  meeting_label text,
  cover_storage_path text,
  created_by uuid,
  expires_at timestamptz,
  deleted_at timestamptz,
  deleted_by uuid,
  created_at timestamptz,
  member_count bigint,
  photo_count bigint,
  trashed_photo_count bigint,
  like_count bigint,
  comment_count bigint,
  trashed_comment_count bigint,
  total_count bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  with params as (
    select
      coalesce(nullif(trim(p_status), ''), 'all') as status_filter,
      coalesce(nullif(trim(p_visibility), ''), 'all') as vis_filter,
      nullif(trim(coalesce(p_query, '')), '') as q_text,
      coalesce(nullif(trim(p_sort), ''), 'newest') as sort_mode,
      greatest(coalesce(p_offset, 0), 0) as safe_offset,
      least(greatest(coalesce(p_limit, 20), 1), 60) as safe_limit,
      now() as now_ts
  ),
  filtered as (
    select
      g.id,
      g.name,
      g.visibility,
      g.has_password,
      g.meeting_label,
      g.cover_storage_path,
      g.created_by,
      g.expires_at,
      g.deleted_at,
      g.deleted_by,
      g.created_at,
      (select count(*)::bigint from public.group_members gm where gm.group_id = g.id) as member_count,
      (select count(*)::bigint from public.lunch_photos lp where lp.group_id = g.id and lp.deleted_at is null) as photo_count,
      (select count(*)::bigint from public.lunch_photos lp where lp.group_id = g.id and lp.deleted_at is not null) as trashed_photo_count,
      (
        select count(*)::bigint
        from public.photo_likes pl
        where pl.group_id = g.id
          and exists (
            select 1
            from public.lunch_photos lp
            where lp.id = pl.photo_id
              and lp.deleted_at is null
          )
      ) as like_count,
      (select count(*)::bigint from public.room_comments rc where rc.group_id = g.id and rc.deleted_at is null) as comment_count,
      (select count(*)::bigint from public.room_comments rc where rc.group_id = g.id and rc.deleted_at is not null) as trashed_comment_count
    from public.groups g
    cross join params p
    left join public.profiles creator on creator.id = g.created_by
    where
      (p.vis_filter not in ('public', 'private') or g.visibility = p.vis_filter)
      and (
        (p.status_filter = 'deleted' and g.deleted_at is not null)
        or (
          p.status_filter <> 'deleted'
          and g.deleted_at is null
          and (
            p.status_filter = 'all'
            or (p.status_filter = 'active' and g.expires_at > p.now_ts)
            or (p.status_filter = 'expired' and g.expires_at <= p.now_ts)
          )
        )
      )
      -- Khi lọc "Sắp đóng sảnh", chỉ lấy phòng đang mở sảnh (chưa hết hạn & chưa xóa mềm)
      and (
        p.sort_mode <> 'expiring_soon'
        or (g.deleted_at is null and g.expires_at > p.now_ts)
      )
      and (
        p.q_text is null
        or g.id::text = p.q_text
        or g.name ilike ('%' || p.q_text || '%')
        or coalesce(g.meeting_label, '') ilike ('%' || p.q_text || '%')
        or coalesce(creator.display_name, '') ilike ('%' || p.q_text || '%')
        or coalesce(creator.email, '') ilike ('%' || p.q_text || '%')
      )
  )
  select
    f.id,
    f.name,
    f.visibility,
    f.has_password,
    f.meeting_label,
    f.cover_storage_path,
    f.created_by,
    f.expires_at,
    f.deleted_at,
    f.deleted_by,
    f.created_at,
    f.member_count,
    f.photo_count,
    f.trashed_photo_count,
    f.like_count,
    f.comment_count,
    f.trashed_comment_count,
    count(*) over () as total_count
  from filtered f
  cross join params p
  order by
    case when p.sort_mode = 'members' then f.member_count end desc nulls last,
    case when p.sort_mode = 'photos' then f.photo_count end desc nulls last,
    case when p.sort_mode = 'expiring_soon' then f.expires_at end asc nulls last,
    f.created_at desc,
    f.id desc
  offset (select safe_offset from params)
  limit (select safe_limit from params);
$$;

revoke all on function public.rpc_admin_list_rooms(text, text, text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.rpc_admin_list_rooms(text, text, text, text, integer, integer) to service_role;

create or replace function public.rpc_admin_user_counts(p_user_ids uuid[])
returns table (
  user_id uuid,
  rooms_created_count bigint,
  trashed_rooms_created_count bigint,
  rooms_joined_count bigint,
  photo_count bigint,
  comment_count bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    uid.user_id,
    (
      select count(*)::bigint
      from public.groups g
      where g.created_by = uid.user_id and g.deleted_at is null
    ) as rooms_created_count,
    (
      select count(*)::bigint
      from public.groups g
      where g.created_by = uid.user_id and g.deleted_at is not null
    ) as trashed_rooms_created_count,
    (
      select count(*)::bigint
      from public.group_members gm
      join public.groups g on g.id = gm.group_id
      where gm.user_id = uid.user_id and g.deleted_at is null
    ) as rooms_joined_count,
    (
      select count(*)::bigint
      from public.lunch_photos lp
      join public.groups g on g.id = lp.group_id
      where lp.uploaded_by = uid.user_id
        and lp.deleted_at is null
        and g.deleted_at is null
    ) as photo_count,
    (
      select count(*)::bigint
      from public.room_comments rc
      join public.groups g on g.id = rc.group_id
      where rc.user_id = uid.user_id
        and rc.deleted_at is null
        and g.deleted_at is null
    ) as comment_count
  from unnest(coalesce(p_user_ids, '{}'::uuid[])) as uid(user_id);
$$;

revoke all on function public.rpc_admin_user_counts(uuid[]) from public, anon, authenticated;
grant execute on function public.rpc_admin_user_counts(uuid[]) to service_role;

commit;

notify pgrst, 'reload schema';

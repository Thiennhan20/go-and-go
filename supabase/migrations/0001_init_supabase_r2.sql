-- ============================================================================
-- Đi Đâu Đây - Migration 0001: Supabase (Postgres + Auth + Realtime) + Cloudflare R2
-- Chạy 1 lần duy nhất trong Supabase SQL Editor của dự án go-and-go
-- ============================================================================

create extension if not exists "pgcrypto";

-- ============================================================================
-- 1. CÁC BẢNG DỮ LIỆU CHÍNH
-- ============================================================================

-- 1. Hồ sơ người dùng (liên kết auth.users, avatar lưu trên Cloudflare R2: avatars/avatar_<userId>_<ts>.jpg)
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  display_name text not null default '',
  avatar_key text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Phòng hoạt động (Công khai / Riêng tư, theo buổi, tự hết hạn sau 24 giờ)
create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 80),
  created_by uuid not null references public.profiles (id),
  visibility text not null default 'public' check (visibility in ('public', 'private')),
  session_type text not null default 'hangout' check (session_type in ('morning', 'lunch', 'afternoon', 'evening', 'hangout')),
  description text check (description is null or char_length(description) <= 240),
  expires_at timestamptz not null default (now() + interval '24 hours'),
  meeting_lat double precision,
  meeting_lng double precision,
  meeting_label text,
  search_radius_m integer not null default 1000 check (search_radius_m between 200 and 10000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. Thành viên trong phòng
create table if not exists public.group_members (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  constraint group_members_group_user_unique unique (group_id, user_id)
);

-- 4. Link mời vào phòng
create table if not exists public.group_invites (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  token text not null unique,
  created_by uuid not null references public.profiles (id),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

-- 5. Địa điểm lưu trong phòng (Google chỉ lưu google_place_id; quán thủ công lưu tên & địa chỉ)
create table if not exists public.group_places (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  source text not null check (source in ('google', 'manual')),
  google_place_id text,
  manual_name text,
  manual_address text,
  category text not null default 'restaurant' check (category in ('restaurant', 'cafe', 'takeaway', 'convenience', 'other')),
  lat double precision,
  lng double precision,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  constraint group_places_source_fields_check check (
    (
      source = 'google'
      and google_place_id is not null
      and manual_name is null
      and manual_address is null
    )
    or (
      source = 'manual'
      and manual_name is not null
      and char_length(trim(manual_name)) between 1 and 120
      and google_place_id is null
    )
  )
);

create unique index if not exists group_places_group_google_uidx
  on public.group_places (group_id, google_place_id)
  where google_place_id is not null;

-- 6. Phiên hoạt động & bình chọn trong phòng (tồn tại 24h)
create table if not exists public.daily_polls (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  poll_date date not null,
  status text not null default 'open' check (status in ('open', 'finalized', 'expired')),
  opened_by uuid not null references public.profiles (id),
  expires_at timestamptz not null default (now() + interval '24 hours'),
  winning_nomination_id uuid,
  winning_place_id uuid references public.group_places (id),
  finalized_mode text check (finalized_mode in ('top_voted', 'manual_no_votes')),
  finalized_by uuid references public.profiles (id),
  finalized_at timestamptz,
  created_at timestamptz not null default now()
);

-- 7. Đề xuất địa điểm trong phiên (mỗi địa điểm xuất hiện tối đa 1 lần trong 1 phiên)
create table if not exists public.poll_nominations (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references public.daily_polls (id) on delete cascade,
  group_id uuid not null references public.groups (id) on delete cascade,
  place_id uuid not null references public.group_places (id) on delete cascade,
  nominated_by uuid not null references public.profiles (id),
  nomination_order integer not null,
  created_at timestamptz not null default now(),
  constraint poll_nominations_poll_place_unique unique (poll_id, place_id)
);

alter table public.daily_polls
  drop constraint if exists daily_polls_winning_nomination_fk;

alter table public.daily_polls
  add constraint daily_polls_winning_nomination_fk
  foreign key (winning_nomination_id) references public.poll_nominations (id) on delete set null;

-- 8. Phiếu bình chọn
create table if not exists public.poll_votes (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references public.daily_polls (id) on delete cascade,
  nomination_id uuid not null references public.poll_nominations (id) on delete cascade,
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint poll_votes_nomination_user_unique unique (nomination_id, user_id)
);

-- 9. Lượt ghé đã xác nhận (phục vụ ưu tiên quán lâu chưa ghé khi hòa phiếu)
create table if not exists public.place_visits (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  place_id uuid not null references public.group_places (id) on delete cascade,
  poll_id uuid not null references public.daily_polls (id) on delete cascade,
  visited_date date not null,
  confirmed_by uuid not null references public.profiles (id),
  confirmed_at timestamptz not null default now(),
  constraint place_visits_poll_unique unique (poll_id)
);

-- 10. Ảnh mọi người đăng lên (lưu trên Cloudflare R2: posts/<groupId>/post_<pollId>_<photoId>.jpg)
create table if not exists public.lunch_photos (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  poll_id uuid not null references public.daily_polls (id) on delete cascade,
  uploaded_by uuid not null references public.profiles (id) on delete cascade,
  storage_path text not null unique,
  caption text check (caption is null or char_length(caption) <= 140),
  location_label text check (location_label is null or char_length(location_label) <= 160),
  location_lat double precision,
  location_lng double precision,
  mime_type text not null,
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 5242880),
  width integer,
  height integer,
  created_at timestamptz not null default now()
);

-- Indexes
create index if not exists groups_visibility_expires_idx on public.groups (visibility, expires_at desc);
create index if not exists group_members_user_group_idx on public.group_members (user_id, group_id);
create index if not exists group_members_group_idx on public.group_members (group_id);
create index if not exists group_invites_group_idx on public.group_invites (group_id, created_at desc);
create index if not exists group_places_group_idx on public.group_places (group_id, created_at desc);
create index if not exists daily_polls_group_expires_idx on public.daily_polls (group_id, expires_at desc);
create index if not exists poll_nominations_poll_order_idx on public.poll_nominations (poll_id, nomination_order);
create index if not exists poll_nominations_group_idx on public.poll_nominations (group_id);
create index if not exists poll_votes_poll_user_idx on public.poll_votes (poll_id, user_id);
create index if not exists poll_votes_group_idx on public.poll_votes (group_id);
create index if not exists place_visits_group_place_idx on public.place_visits (group_id, place_id, visited_date desc);
create index if not exists lunch_photos_group_created_idx on public.lunch_photos (group_id, created_at desc);
create index if not exists lunch_photos_poll_idx on public.lunch_photos (poll_id);

-- Trigger tự động tạo hồ sơ khi người dùng xác minh OTP lần đầu
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, display_name)
  values (
    new.id,
    new.email,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''), '')
  )
  on conflict (id) do update
    set email = excluded.email;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- Kích hoạt Supabase Realtime
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.daily_polls; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.poll_nominations; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.poll_votes; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.place_visits; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.lunch_photos; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.group_members; exception when duplicate_object then null; end;
  end if;
end;
$$;

-- ============================================================================
-- 2. HÀM PHỤ TRỢ & ROW LEVEL SECURITY (RLS)
-- ============================================================================

create or replace function public.vietnam_today()
returns date
language sql
stable
set search_path = ''
as $$
  select (now() at time zone 'Asia/Ho_Chi_Minh')::date;
$$;

create or replace function public.is_public_group(p_group_id uuid)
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
  );
$$;

create or replace function public.is_group_member(p_group_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.group_members gm
    where gm.group_id = p_group_id
      and gm.user_id = (select auth.uid())
  );
$$;

create or replace function public.is_group_owner(p_group_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.group_members gm
    where gm.group_id = p_group_id
      and gm.user_id = (select auth.uid())
      and gm.role = 'owner'
  );
$$;

create or replace function public.shares_group_with(p_user_id uuid)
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
    where a.user_id = (select auth.uid())
      and b.user_id = p_user_id
  );
$$;

alter table public.profiles enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.group_invites enable row level security;
alter table public.group_places enable row level security;
alter table public.daily_polls enable row level security;
alter table public.poll_nominations enable row level security;
alter table public.poll_votes enable row level security;
alter table public.place_visits enable row level security;
alter table public.lunch_photos enable row level security;

-- profiles
create policy profiles_select_public_or_member on public.profiles
  for select to anon, authenticated
  using (
    (select public.shares_group_with(id))
    or exists (
      select 1
      from public.group_members gm
      join public.groups g on g.id = gm.group_id
      where gm.user_id = profiles.id
        and g.visibility = 'public'
    )
  );

create policy profiles_insert_self on public.profiles
  for insert to authenticated
  with check (id = (select auth.uid()));

create policy profiles_update_self on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- groups (sảnh hiển thị cả phòng Công khai và Riêng tư)
create policy groups_select_lobby on public.groups
  for select to anon, authenticated
  using (true);

create policy groups_update_owner on public.groups
  for update to authenticated
  using ((select public.is_group_owner(id)))
  with check ((select public.is_group_owner(id)));

-- group_members
create policy group_members_select_public_or_member on public.group_members
  for select to anon, authenticated
  using (
    (select public.is_public_group(group_id))
    or (select public.is_group_member(group_id))
  );

create policy group_members_delete_owner_or_self on public.group_members
  for delete to authenticated
  using (
    (select public.is_group_owner(group_id))
    or user_id = (select auth.uid())
  );

-- group_invites (thành viên xem được link mời còn hạn để sao chép; chỉ chủ phòng tạo/thu hồi)
create policy group_invites_select_member_active on public.group_invites
  for select to authenticated
  using (
    (select public.is_group_owner(group_id))
    or (
      (select public.is_group_member(group_id))
      and revoked_at is null
      and expires_at > now()
    )
  );

create policy group_invites_insert_owner on public.group_invites
  for insert to authenticated
  with check ((select public.is_group_owner(group_id)));

create policy group_invites_update_owner on public.group_invites
  for update to authenticated
  using ((select public.is_group_owner(group_id)))
  with check ((select public.is_group_owner(group_id)));

-- group_places
create policy group_places_select_public_or_member on public.group_places
  for select to anon, authenticated
  using (
    (select public.is_public_group(group_id))
    or (select public.is_group_member(group_id))
  );

create policy group_places_insert_member on public.group_places
  for insert to authenticated
  with check (
    (select public.is_group_member(group_id))
    and created_by = (select auth.uid())
  );

-- daily_polls / nominations / votes / visits
create policy daily_polls_select_public_or_member on public.daily_polls
  for select to anon, authenticated
  using (
    (select public.is_public_group(group_id))
    or (select public.is_group_member(group_id))
  );

create policy poll_nominations_select_public_or_member on public.poll_nominations
  for select to anon, authenticated
  using (
    (select public.is_public_group(group_id))
    or (select public.is_group_member(group_id))
  );

create policy poll_votes_select_public_or_member on public.poll_votes
  for select to anon, authenticated
  using (
    (select public.is_public_group(group_id))
    or (select public.is_group_member(group_id))
  );

create policy place_visits_select_public_or_member on public.place_visits
  for select to anon, authenticated
  using (
    (select public.is_public_group(group_id))
    or (select public.is_group_member(group_id))
  );

-- lunch_photos (ảnh vật lý lưu trên Cloudflare R2; DB lưu R2 object key + metadata)
create policy lunch_photos_select_public_or_member on public.lunch_photos
  for select to anon, authenticated
  using (
    (select public.is_public_group(group_id))
    or (select public.is_group_member(group_id))
  );

create policy lunch_photos_insert_active_room on public.lunch_photos
  for insert to authenticated
  with check (
    (select public.is_group_member(group_id))
    and uploaded_by = (select auth.uid())
    and exists (
      select 1
      from public.daily_polls dp
      where dp.id = poll_id
        and dp.group_id = lunch_photos.group_id
        and dp.status in ('open', 'finalized')
        and dp.expires_at > now()
    )
  );

create policy lunch_photos_delete_author_or_owner on public.lunch_photos
  for delete to authenticated
  using (
    uploaded_by = (select auth.uid())
    or (select public.is_group_owner(group_id))
  );

-- ============================================================================
-- 3. CÁC HÀM GIAO DỊCH (RPC) ĐỒNG BỘ 24 GIỜ & CHỐNG RACE CONDITION
-- ============================================================================

create or replace function public.rpc_create_group(
  p_name text,
  p_meeting_lat double precision default null,
  p_meeting_lng double precision default null,
  p_meeting_label text default null,
  p_visibility text default 'public',
  p_session_type text default 'hangout',
  p_description text default null
)
returns public.groups
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_group public.groups;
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
    name,
    created_by,
    meeting_lat,
    meeting_lng,
    meeting_label,
    visibility,
    session_type,
    description,
    expires_at
  )
  values (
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
  where gi.token = p_token;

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

create or replace function public.rpc_join_group_by_invite(p_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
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

create or replace function public.rpc_join_public_group(p_group_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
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

create or replace function public.rpc_expire_stale_polls(p_group_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if not public.is_public_group(p_group_id) and not public.is_group_member(p_group_id) then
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

create or replace function public.rpc_open_daily_poll(p_group_id uuid)
returns public.daily_polls
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_today date := public.vietnam_today();
  v_group public.groups;
  v_poll public.daily_polls;
begin
  if v_user_id is null then
    raise exception 'UNAUTHORIZED';
  end if;

  if not public.is_group_owner(p_group_id) then
    raise exception 'FORBIDDEN_OWNER_ONLY';
  end if;

  select * into v_group
  from public.groups
  where id = p_group_id;

  if v_group.expires_at <= now() then
    raise exception 'POLL_EXPIRED';
  end if;

  perform public.rpc_expire_stale_polls(p_group_id);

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

create or replace function public.rpc_nominate_place(
  p_poll_id uuid,
  p_place_id uuid
)
returns public.poll_nominations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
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

  if not public.is_group_member(v_poll.group_id) then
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

create or replace function public.rpc_set_vote(
  p_nomination_id uuid,
  p_selected boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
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

  if not public.is_group_member(v_poll.group_id) then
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

create or replace function public.rpc_finalize_poll(
  p_poll_id uuid,
  p_manual_nomination_id uuid default null
)
returns public.daily_polls
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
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

  if not public.is_group_owner(v_poll.group_id) then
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

create or replace function public.rpc_confirm_visit(p_poll_id uuid)
returns public.place_visits
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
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

  if not public.is_group_owner(v_poll.group_id) then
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


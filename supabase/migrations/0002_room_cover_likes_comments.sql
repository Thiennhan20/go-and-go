-- Đi Đâu Đây - Migration 0002:
--   1. Ảnh bìa phòng bắt buộc khi tạo phòng (`groups.cover_storage_path` lưu key R2 covers/<groupId>/cover_<ts>.jpg)
--   2. Tương tác thả tim trên từng ảnh (`photo_likes`) và luồng bình luận realtime theo phòng (`room_comments`)
--   3. Khóa Way B ở cấp RLS: chỉ thành viên đã tham gia phòng mới xem được ảnh chi tiết (`lunch_photos`),
--      lượt thích (`photo_likes`) và bình luận (`room_comments`) bên trong phòng
--   4. Hàm `rpc_lobby_room_stats` trả số liệu tổng hợp công khai trên sảnh cho cả khách & non-member

alter table public.groups
  add column if not exists cover_storage_path text;

create table if not exists public.photo_likes (
  id uuid primary key default gen_random_uuid(),
  photo_id uuid not null references public.lunch_photos(id) on delete cascade,
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (photo_id, user_id)
);

create index if not exists idx_photo_likes_photo on public.photo_likes(photo_id);
create index if not exists idx_photo_likes_group on public.photo_likes(group_id);

create table if not exists public.room_comments (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  content text not null check (char_length(trim(content)) between 1 and 500),
  created_at timestamptz not null default now()
);

create index if not exists idx_room_comments_group_created
  on public.room_comments(group_id, created_at asc);

-- Thêm bảng vào supabase_realtime (idempotent)
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.photo_likes; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.room_comments; exception when duplicate_object then null; end;
  end if;
end;
$$;

alter table public.photo_likes enable row level security;
alter table public.room_comments enable row level security;

-- ============================================================================
-- Way B RLS: Ẩn ảnh chi tiết, like và comment với khách / người chưa tham gia
-- ============================================================================

drop policy if exists lunch_photos_select_public_or_member on public.lunch_photos;
drop policy if exists lunch_photos_select_member on public.lunch_photos;

create policy lunch_photos_select_member on public.lunch_photos
  for select to authenticated
  using ((select public.is_group_member(group_id)));

-- photo_likes policies
drop policy if exists photo_likes_select_member on public.photo_likes;
create policy photo_likes_select_member on public.photo_likes
  for select to authenticated
  using ((select public.is_group_member(group_id)));

drop policy if exists photo_likes_insert_member on public.photo_likes;
create policy photo_likes_insert_member on public.photo_likes
  for insert to authenticated
  with check (
    (select public.is_group_member(group_id))
    and user_id = (select auth.uid())
    and exists (
      select 1
      from public.groups g
      where g.id = photo_likes.group_id
        and g.expires_at > now()
    )
    and exists (
      select 1
      from public.lunch_photos lp
      where lp.id = photo_likes.photo_id
        and lp.group_id = photo_likes.group_id
    )
  );

drop policy if exists photo_likes_delete_self on public.photo_likes;
create policy photo_likes_delete_self on public.photo_likes
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- room_comments policies
drop policy if exists room_comments_select_member on public.room_comments;
create policy room_comments_select_member on public.room_comments
  for select to authenticated
  using ((select public.is_group_member(group_id)));

drop policy if exists room_comments_insert_member on public.room_comments;
create policy room_comments_insert_member on public.room_comments
  for insert to authenticated
  with check (
    (select public.is_group_member(group_id))
    and user_id = (select auth.uid())
    and exists (
      select 1
      from public.groups g
      where g.id = room_comments.group_id
        and g.expires_at > now()
    )
  );

drop policy if exists room_comments_delete_author_or_owner on public.room_comments;
create policy room_comments_delete_author_or_owner on public.room_comments
  for delete to authenticated
  using (
    user_id = (select auth.uid())
    or (select public.is_group_owner(group_id))
  );

-- ============================================================================
-- RPC tổng hợp số liệu sảnh chờ cho cả khách & non-member
-- ============================================================================

create or replace function public.rpc_lobby_room_stats(p_group_ids uuid[])
returns table (
  group_id uuid,
  member_count bigint,
  photo_count bigint,
  like_count bigint,
  comment_count bigint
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
    (select count(*) from public.room_comments rc where rc.group_id = g.id) as comment_count
  from public.groups g
  where g.id = any(coalesce(p_group_ids, '{}'::uuid[]));
$$;

grant execute on function public.rpc_lobby_room_stats(uuid[]) to anon, authenticated;


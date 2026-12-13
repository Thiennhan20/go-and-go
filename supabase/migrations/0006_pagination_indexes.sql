-- Composite indexes phục vụ keyset pagination (created_at desc, id desc)
-- và các truy vấn tổng hợp cho sảnh / feed / phòng

create index if not exists idx_groups_created_id_desc
  on public.groups (created_at desc, id desc);

create index if not exists idx_groups_expires_created_id
  on public.groups (expires_at, created_at desc, id desc);

create index if not exists idx_lunch_photos_group_created_id_desc
  on public.lunch_photos (group_id, created_at desc, id desc);

create index if not exists idx_lunch_photos_created_id_desc
  on public.lunch_photos (created_at desc, id desc);

create index if not exists idx_room_comments_group_created_id_desc
  on public.room_comments (group_id, created_at desc, id desc);

create index if not exists idx_daily_polls_group_created_desc
  on public.daily_polls (group_id, created_at desc);


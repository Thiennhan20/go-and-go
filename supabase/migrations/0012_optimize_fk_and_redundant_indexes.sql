-- ============================================================================
-- Đi Đâu Đây - Migration 0012 (Hướng 1 - Tối ưu Index FK & dọn index thừa):
--   1. Tạo 8 index B-tree cho các khóa ngoại có truy vấn thật hoặc dính ON DELETE
--   2. Xóa 3 index trùng tiền tố trái để giảm dung lượng và chi phí ghi DB
--   Ghi chú: 7 khóa ngoại lưu vết (audit) không bao giờ lọc/join và không có
--   ON DELETE CASCADE được cố tình giữ nguyên để tránh phát sinh Unused Index.
-- ============================================================================

begin;

-- 1. Nhóm truy vấn thật hằng ngày (`rpc_public_profiles` kiểm tra người tạo phòng)
create index if not exists idx_groups_created_by
  on public.groups (created_by);

-- 2. Nhóm FK có ON DELETE CASCADE / SET NULL trên bảng dữ liệu phát sinh nhiều
create index if not exists idx_lunch_photos_uploaded_by
  on public.lunch_photos (uploaded_by);

create index if not exists idx_photo_likes_user_id
  on public.photo_likes (user_id);

create index if not exists idx_room_comments_user_id
  on public.room_comments (user_id);

create index if not exists idx_poll_votes_user_id
  on public.poll_votes (user_id);

create index if not exists idx_poll_nominations_place_id
  on public.poll_nominations (place_id);

create index if not exists idx_place_visits_place_id
  on public.place_visits (place_id);

create index if not exists idx_daily_polls_winning_nomination_id
  on public.daily_polls (winning_nomination_id);

-- 3. Dọn 3 index thừa (đã nằm ở tiền tố trái của UNIQUE hoặc index composite mới)
-- Đã có `group_members_group_user_unique (group_id, user_id)`
drop index if exists public.group_members_group_idx;

-- Đã có UNIQUE `(photo_id, user_id)` trên `public.photo_likes`
drop index if exists public.idx_photo_likes_photo;

-- Đã có `idx_lunch_photos_group_created_id_desc (group_id, created_at desc, id desc)`
drop index if exists public.lunch_photos_group_created_idx;

commit;


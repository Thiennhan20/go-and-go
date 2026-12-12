-- Đi Đâu Đây - Migration 0004:
--   Bổ sung cột thumbnail_storage_path cho bảng lunch_photos để lưu bản thu nhỏ (640px)
--   hiển thị nhanh ngoài lưới ảnh & bảng tin, giữ bản 2048px cho chế độ xem phóng to.

alter table public.lunch_photos
  add column if not exists thumbnail_storage_path text;


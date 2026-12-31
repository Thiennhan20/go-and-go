-- 0023_media_formats_and_video.sql
-- Mở rộng hỗ trợ nhiều định dạng ảnh (JPG, PNG, WebP, GIF động, AVIF; HEIC chuyển ở client)
-- và video (MP4, MOV, WebM, M4V, 3GP, OGG, MKV — tối đa 100 MiB qua Direct R2 Presigned PUT).
-- Idempotent và an toàn cho dữ liệu hiện có (mọi dòng cũ mặc định media_type = 'image').

begin;

-- 1. Mở rộng bảng public.lunch_photos
alter table public.lunch_photos
  add column if not exists media_type text not null default 'image';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.lunch_photos'::regclass
      and conname = 'lunch_photos_media_type_check'
  ) then
    alter table public.lunch_photos
      add constraint lunch_photos_media_type_check
      check (media_type in ('image', 'video'));
  end if;
end $$;

alter table public.lunch_photos
  add column if not exists duration_seconds integer;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.lunch_photos'::regclass
      and conname = 'lunch_photos_duration_seconds_check'
  ) then
    alter table public.lunch_photos
      add constraint lunch_photos_duration_seconds_check
      check (duration_seconds is null or (duration_seconds >= 0 and duration_seconds <= 7200));
  end if;
end $$;

-- Gỡ mọi CHECK constraint cũ trên cột size_bytes (ví dụ lunch_photos_size_bytes_check 5 MiB từ 0001)
do $$
declare
  v_conname text;
begin
  for v_conname in
    select c.conname
    from pg_constraint c
    where c.conrelid = 'public.lunch_photos'::regclass
      and c.contype = 'c'
      and c.conname <> 'lunch_photos_size_bytes_by_media_type_check'
      and pg_get_constraintdef(c.oid) ilike '%size_bytes%'
  loop
    execute format('alter table public.lunch_photos drop constraint if exists %I', v_conname);
  end loop;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.lunch_photos'::regclass
      and conname = 'lunch_photos_size_bytes_by_media_type_check'
  ) then
    alter table public.lunch_photos
      add constraint lunch_photos_size_bytes_by_media_type_check
      check (
        size_bytes > 0
        and (
          (media_type = 'image' and size_bytes <= 15728640)
          or (media_type = 'video' and size_bytes <= 104857600)
        )
      );
  end if;
end $$;

-- 2. Mở rộng bảng public.pending_photo_uploads để khóa định dạng & giới hạn ngay từ ticket presign
alter table public.pending_photo_uploads
  add column if not exists media_type text not null default 'image';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.pending_photo_uploads'::regclass
      and conname = 'pending_photo_uploads_media_type_check'
  ) then
    alter table public.pending_photo_uploads
      add constraint pending_photo_uploads_media_type_check
      check (media_type in ('image', 'video'));
  end if;
end $$;

alter table public.pending_photo_uploads
  add column if not exists expected_mime_type text not null default 'image/jpeg';

commit;

notify pgrst, 'reload schema';


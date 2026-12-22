-- ============================================================================
-- Đi Đâu Đây - Migration 0016: Seasonal AI Studio (Gemini + Lịch lễ tự động)
--   1. Tạo 4 bảng riêng tư (`seasonal_settings`, `seasonal_events`,
--      `seasonal_revisions`, `seasonal_chat_messages`)
--   2. Bật RLS, KHÔNG cấp bất kỳ policy/quyền nào cho `anon`/`authenticated`
--      (chỉ `service_role` phía server được phép đọc/ghi)
--   3. Đánh đầy đủ index trên mọi khóa ngoại (tránh cảnh báo Unindexed FK)
--   4. Seed sẵn lịch các dịp lễ Việt Nam & Quốc tế 2026–2028 (đã quy đổi Âm lịch)
-- ============================================================================

create table if not exists public.seasonal_settings (
  id integer primary key default 1 check (id = 1),
  global_enabled boolean not null default true,
  pinned_event_id uuid,
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.seasonal_events (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  occasion_hint text not null default '',
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  lead_days integer not null default 3 check (lead_days >= 0 and lead_days <= 30),
  is_enabled boolean not null default true,
  auto_generate boolean not null default true,
  generate_banner boolean not null default true,
  active_revision_id uuid,
  status text not null default 'scheduled'
    check (status in ('scheduled', 'generating', 'ready', 'failed')),
  retry_count integer not null default 0 check (retry_count >= 0),
  last_error text,
  last_prepared_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

create table if not exists public.seasonal_revisions (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.seasonal_events (id) on delete cascade,
  version integer not null check (version >= 1),
  source text not null check (source in ('cron', 'admin_generate', 'admin_chat', 'preset')),
  prompt_used text not null,
  summary text,
  config_json jsonb not null,
  banner_r2_key text,
  banner_prompt text,
  model_text text,
  model_image text,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (event_id, version)
);

create table if not exists public.seasonal_chat_messages (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.seasonal_events (id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  revision_id uuid references public.seasonal_revisions (id) on delete set null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'seasonal_events_active_revision_fk'
  ) then
    alter table public.seasonal_events
      add constraint seasonal_events_active_revision_fk
      foreign key (active_revision_id)
      references public.seasonal_revisions (id)
      on delete set null;
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'seasonal_settings_pinned_event_fk'
  ) then
    alter table public.seasonal_settings
      add constraint seasonal_settings_pinned_event_fk
      foreign key (pinned_event_id)
      references public.seasonal_events (id)
      on delete set null;
  end if;
end $$;

-- Indexes cho truy vấn lịch & toàn bộ khóa ngoại
create index if not exists seasonal_events_window_idx
  on public.seasonal_events (is_enabled, starts_at, ends_at);
create index if not exists seasonal_events_created_by_idx
  on public.seasonal_events (created_by);
create index if not exists seasonal_events_active_rev_idx
  on public.seasonal_events (active_revision_id);

create index if not exists seasonal_revisions_event_created_idx
  on public.seasonal_revisions (event_id, version desc);
create index if not exists seasonal_revisions_created_by_idx
  on public.seasonal_revisions (created_by);

create index if not exists seasonal_chat_messages_event_created_idx
  on public.seasonal_chat_messages (event_id, created_at asc);
create index if not exists seasonal_chat_messages_rev_idx
  on public.seasonal_chat_messages (revision_id);
create index if not exists seasonal_chat_messages_created_by_idx
  on public.seasonal_chat_messages (created_by);

create index if not exists seasonal_settings_pinned_idx
  on public.seasonal_settings (pinned_event_id);
create index if not exists seasonal_settings_updated_by_idx
  on public.seasonal_settings (updated_by);

-- Khóa chặt RLS: chỉ service_role được truy cập
alter table public.seasonal_settings enable row level security;
alter table public.seasonal_events enable row level security;
alter table public.seasonal_revisions enable row level security;
alter table public.seasonal_chat_messages enable row level security;

revoke all on table public.seasonal_settings from public, anon, authenticated;
revoke all on table public.seasonal_events from public, anon, authenticated;
revoke all on table public.seasonal_revisions from public, anon, authenticated;
revoke all on table public.seasonal_chat_messages from public, anon, authenticated;

grant select, insert, update, delete on table public.seasonal_settings to service_role;
grant select, insert, update, delete on table public.seasonal_events to service_role;
grant select, insert, update, delete on table public.seasonal_revisions to service_role;
grant select, insert, update, delete on table public.seasonal_chat_messages to service_role;

-- Seed cấu hình toàn cục
insert into public.seasonal_settings (id, global_enabled)
values (1, true)
on conflict (id) do nothing;

-- Seed lịch các dịp lễ phổ biến 2026–2028 (múi giờ Việt Nam +07:00, đã quy đổi Âm lịch chuẩn)
insert into public.seasonal_events (
  slug, name, occasion_hint, starts_at, ends_at, lead_days, is_enabled, auto_generate, generate_banner
)
values
  (
    'giang-sinh-2026',
    'Giáng Sinh 2026',
    'Mùa đông Noel ấm áp với tuyết rơi nhẹ, xanh thông, đỏ gạch và ánh vàng nến',
    '2026-12-01 00:00:00+07', '2026-12-29 00:00:00+07', 3, true, true, true
  ),
  (
    'tet-duong-lich-2027',
    'Tết Dương lịch 2027',
    'Chào năm mới 2027 rộn ràng, pháo hoa vàng kim lấp lánh và confetti tinh tế',
    '2026-12-29 00:00:00+07', '2027-01-04 00:00:00+07', 3, true, true, true
  ),
  (
    'tet-nguyen-dan-2027',
    'Tết Nguyên Đán Đinh Mùi 2027',
    'Mùng 1 là 06/02/2027. Hoa mai vàng, hoa đào hồng phai, đèn lồng đỏ vàng rực rỡ và ấm cúng',
    '2027-02-02 00:00:00+07', '2027-02-13 00:00:00+07', 4, true, true, true
  ),
  (
    'valentine-2027',
    'Valentine 14/2',
    'Lễ tình nhân ngọt ngào, trái tim nhỏ bay nhẹ, tông hồng phấn và đỏ rượu tinh tế',
    '2027-02-13 00:00:00+07', '2027-02-16 00:00:00+07', 3, true, true, true
  ),
  (
    'quoc-te-phu-nu-2027',
    'Quốc tế Phụ nữ 8/3',
    'Cánh hoa xuân dịu dàng, sắc hồng san hô và vàng kem tươi tắn chúc mừng ngày 8/3',
    '2027-03-07 00:00:00+07', '2027-03-10 00:00:00+07', 3, true, true, true
  ),
  (
    'giai-phong-30-4-2027',
    'Lễ 30/4 – 1/5',
    'Kỳ nghỉ lễ rực rỡ cờ hoa đỏ sao vàng, confetti vui tươi cho những chuyến đi chơi',
    '2027-04-29 00:00:00+07', '2027-05-03 00:00:00+07', 3, true, true, true
  ),
  (
    'quoc-khanh-2-9-2027',
    'Quốc khánh 2/9',
    'Tự hào ngày Quốc khánh Việt Nam với ngôi sao vàng, ruy băng đỏ thắm và ánh sáng ấm',
    '2027-09-01 00:00:00+07', '2027-09-04 00:00:00+07', 3, true, true, true
  ),
  (
    'trung-thu-2027',
    'Tết Trung Thu 2027',
    'Rằm 15/8 Âm lịch là 15/09/2027. Đèn lồng giấy ấm áp, trăng rằm vàng dịu và sao lấp lánh',
    '2027-09-12 00:00:00+07', '2027-09-17 00:00:00+07', 3, true, true, true
  ),
  (
    'phu-nu-vn-20-10-2027',
    'Phụ nữ Việt Nam 20/10',
    'Mùa thu dịu nhẹ với cánh hoa hồng, sắc đào pastel và lời chúc ấm áp ngày 20/10',
    '2027-10-19 00:00:00+07', '2027-10-22 00:00:00+07', 3, true, true, true
  ),
  (
    'halloween-2027',
    'Halloween 2027',
    'Đêm hội hóa trang vui nhộn, dơi nhỏ, bí ngô cam ấm và ánh tím huyền bí không quá đáng sợ',
    '2027-10-27 00:00:00+07', '2027-11-02 00:00:00+07', 3, true, true, true
  ),
  (
    'nha-giao-20-11-2027',
    'Nhà giáo Việt Nam 20/11',
    'Lá thu vàng nhẹ rơi êm đềm, tông nâu cam ấm và tinh thần tri ân thầy cô ngày 20/11',
    '2027-11-19 00:00:00+07', '2027-11-22 00:00:00+07', 3, true, true, true
  ),
  (
    'giang-sinh-2027',
    'Giáng Sinh 2027',
    'Mùa đông Noel ấm áp với tuyết rơi nhẹ, xanh thông, đỏ gạch và ánh vàng nến',
    '2027-12-01 00:00:00+07', '2027-12-29 00:00:00+07', 3, true, true, true
  ),
  (
    'tet-duong-lich-2028',
    'Tết Dương lịch 2028',
    'Chào năm mới 2028 tươi sáng, tia sáng vàng kim lấp lánh và confetti rộn ràng',
    '2027-12-29 00:00:00+07', '2028-01-04 00:00:00+07', 3, true, true, true
  ),
  (
    'tet-nguyen-dan-2028',
    'Tết Nguyên Đán Mậu Thân 2028',
    'Mùng 1 là 26/01/2028. Hoa mai vàng, hoa đào hồng phai, đèn lồng đỏ vàng ấm áp ngày xuân',
    '2028-01-22 00:00:00+07', '2028-02-02 00:00:00+07', 4, true, true, true
  )
on conflict (slug) do nothing;


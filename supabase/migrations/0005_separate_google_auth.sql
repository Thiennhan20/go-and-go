-- ============================================================================
-- Đi Đâu Đây - Migration 0005: Phân tách tài khoản Email và tài khoản Google
-- Chạy trong Supabase SQL Editor của dự án go-and-go
-- ============================================================================

alter table public.profiles
  add column if not exists auth_provider text not null default 'email',
  add column if not exists google_sub text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'profiles_auth_provider_check'
  ) then
    alter table public.profiles
      add constraint profiles_auth_provider_check
      check (auth_provider in ('email', 'google'));
  end if;
end $$;

create unique index if not exists profiles_google_sub_uidx
  on public.profiles (google_sub)
  where google_sub is not null;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_provider text;
  v_contact_email text;
  v_display_name text;
  v_google_sub text;
begin
  v_provider := case
    when new.raw_user_meta_data ->> 'auth_provider' = 'google' then 'google'
    else 'email'
  end;

  v_contact_email := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'contact_email'), ''),
    new.email
  );

  v_display_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''),
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
    ''
  );

  v_google_sub := nullif(trim(new.raw_user_meta_data ->> 'google_sub'), '');

  insert into public.profiles (id, email, display_name, auth_provider, google_sub)
  values (new.id, v_contact_email, v_display_name, v_provider, v_google_sub)
  on conflict (id) do update
    set email = coalesce(nullif(trim(excluded.email), ''), public.profiles.email),
        auth_provider = excluded.auth_provider,
        google_sub = coalesce(excluded.google_sub, public.profiles.google_sub);

  return new;
end;
$$;


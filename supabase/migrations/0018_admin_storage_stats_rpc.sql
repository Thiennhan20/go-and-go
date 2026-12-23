create or replace function public.rpc_admin_photo_storage_bytes()
returns bigint
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sum(size_bytes), 0)::bigint
  from public.lunch_photos;
$$;

revoke all on function public.rpc_admin_photo_storage_bytes() from public, anon, authenticated;
grant execute on function public.rpc_admin_photo_storage_bytes() to service_role;


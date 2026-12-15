-- ============================================================================
-- Đi Đâu Đây - Migration 0011 (Phương án A - Bước 2 / Lock Down Client Access):
--   CHỈ CHẠY FILE NÀY SAU KHI:
--     1. Đã chạy `0010_rpc_service_role_prepare.sql` trên Supabase
--     2. Đã push code Next.js mới & Cloudflare Workers deploy xong (/api/health xanh)
--   Tác dụng:
--     - Thu hồi hoàn toàn quyền `PUBLIC`, `anon`, `authenticated` trên toàn bộ 15 `public.rpc_*`
--     - Chỉ giữ quyền `EXECUTE` cho `service_role` (Next.js server gọi qua `admin.rpc(...)`)
--     - Xóa sạch 20/20 cảnh báo `SECURITY DEFINER` trong Supabase Security Advisor
-- ============================================================================

begin;

revoke all on function public.rpc_create_group(
  text,
  double precision,
  double precision,
  text,
  text,
  text,
  text,
  uuid,
  text,
  text,
  uuid
) from public, anon, authenticated;
grant execute on function public.rpc_create_group(
  text,
  double precision,
  double precision,
  text,
  text,
  text,
  text,
  uuid,
  text,
  text,
  uuid
) to service_role;

revoke all on function public.rpc_join_group_by_invite(text, uuid) from public, anon, authenticated;
grant execute on function public.rpc_join_group_by_invite(text, uuid) to service_role;

revoke all on function public.rpc_join_public_group(uuid, uuid) from public, anon, authenticated;
grant execute on function public.rpc_join_public_group(uuid, uuid) to service_role;

revoke all on function public.rpc_expire_stale_polls(uuid, uuid) from public, anon, authenticated;
grant execute on function public.rpc_expire_stale_polls(uuid, uuid) to service_role;

revoke all on function public.rpc_open_daily_poll(uuid, uuid) from public, anon, authenticated;
grant execute on function public.rpc_open_daily_poll(uuid, uuid) to service_role;

revoke all on function public.rpc_nominate_place(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.rpc_nominate_place(uuid, uuid, uuid) to service_role;

revoke all on function public.rpc_set_vote(uuid, boolean, uuid) from public, anon, authenticated;
grant execute on function public.rpc_set_vote(uuid, boolean, uuid) to service_role;

revoke all on function public.rpc_finalize_poll(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.rpc_finalize_poll(uuid, uuid, uuid) to service_role;

revoke all on function public.rpc_confirm_visit(uuid, uuid) from public, anon, authenticated;
grant execute on function public.rpc_confirm_visit(uuid, uuid) to service_role;

revoke all on function public.rpc_set_group_password(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.rpc_set_group_password(uuid, text, uuid) to service_role;

revoke all on function public.rpc_preview_invite(text) from public, anon, authenticated;
grant execute on function public.rpc_preview_invite(text) to service_role;

revoke all on function public.rpc_lobby_room_stats(uuid[]) from public, anon, authenticated;
grant execute on function public.rpc_lobby_room_stats(uuid[]) to service_role;

revoke all on function public.rpc_public_profiles(uuid[], uuid) from public, anon, authenticated;
grant execute on function public.rpc_public_profiles(uuid[], uuid) to service_role;

revoke all on function public.rpc_list_lobby_groups(
  boolean,
  text,
  text,
  text,
  timestamptz,
  uuid,
  integer,
  uuid
) from public, anon, authenticated;
grant execute on function public.rpc_list_lobby_groups(
  boolean,
  text,
  text,
  text,
  timestamptz,
  uuid,
  integer,
  uuid
) to service_role;

revoke all on function public.rpc_get_lobby_group(uuid, uuid) from public, anon, authenticated;
grant execute on function public.rpc_get_lobby_group(uuid, uuid) to service_role;

commit;

notify pgrst, 'reload schema';


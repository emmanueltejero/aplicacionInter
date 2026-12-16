-- Límites de referencia en MB decimales. Ajustar al plan antes de ejecutar.
begin;
create or replace function public.club_storage_usage()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  database_limit_mb constant integer := 500;
  files_limit_mb constant integer := 1000;
begin
  if public.is_club_admin() is not true then
    raise exception 'Solo administradores' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'databaseBytes', pg_database_size(current_database()),
    'filesBytes', (select coalesce(sum((metadata->>'size')::bigint), 0) from storage.objects),
    'databaseLimitMB', database_limit_mb,
    'filesLimitMB', files_limit_mb
  );
end;
$$;
revoke all on function public.club_storage_usage() from public, anon, authenticated;
grant execute on function public.club_storage_usage() to authenticated;
commit;

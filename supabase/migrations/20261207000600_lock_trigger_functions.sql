-- Gatefold · security advisor: trigger functions (counters, notifications,
-- activity) must not be callable through the API (/rest/v1/rpc/...). Triggers
-- keep firing: PostgreSQL does not check EXECUTE when it runs a trigger.
-- Helpers used inside RLS policies (can_see_user, is_staff, …) stay callable.
do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prorettype = 'trigger'::regtype
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
  end loop;
end $$;

-- New trigger functions in later migrations need the same revoke.

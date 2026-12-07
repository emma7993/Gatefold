-- Las funciones de triggers no se pueden llamar por la API, pero los triggers siguen funcionando.
begin;
select no_plan();
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prorettype = 'trigger'::regtype
     and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))),
  0, 'no trigger function is executable by anon/authenticated');
select ok(has_function_privilege('anon', 'public.can_see_user(uuid)', 'execute'), 'RLS helpers stay callable');
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a1', 'ana@example.com'), ('00000000-0000-0000-0000-0000000000b2', 'beto@example.com');
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
select lives_ok($$ select public.follow_user('00000000-0000-0000-0000-0000000000b2') $$, 'following still works (fires triggers)');
reset role;
select is((select followers_count from public.profiles where id = '00000000-0000-0000-0000-0000000000b2'), 1, 'counter trigger still ran');
select * from finish();
rollback;

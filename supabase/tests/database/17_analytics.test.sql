-- Medición de uso: cada quien manda sus eventos; solo el equipo los lee.
begin;
select no_plan();
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'ana@example.com'),
  ('00000000-0000-0000-0000-0000000000b2', 'beto@example.com');
update public.profiles set onboarded_at = now() - interval '10 days', username = 'ana' where id = '00000000-0000-0000-0000-0000000000a1';
update public.profiles set role = 'staff', username = 'beto' where id = '00000000-0000-0000-0000-0000000000b2';

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
select lives_ok($$ insert into public.app_events (session_id, name, screen, platform) values (gen_random_uuid(), 'screen_view', '/album/:id', 'web') $$, 'people record their own events');
select throws_ok($$ insert into public.app_events (user_id, session_id, name) values ('00000000-0000-0000-0000-0000000000b2', gen_random_uuid(), 'screen_view') $$, '42501', null, 'not in someone else''s name');
select throws_ok($$ insert into public.app_events (session_id, name) values (gen_random_uuid(), 'DROP TABLE') $$, '23514', null, 'event names are validated');
select is((select count(*)::int from public.app_events), 0, 'people cannot read events');
select throws_ok($$ select public.analytics_summary(30) $$, '42501', null, 'summary is team only');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
select is((select count(*)::int from public.app_events), 1, 'the team reads events');
select is((public.analytics_summary(30) ->> 'active_7d')::int, 1, 'summary counts active people');
select is(jsonb_array_length(public.analytics_summary(30) -> 'daily'), 30, 'one row per day');
select is((public.analytics_summary(30) -> 'screens' -> 0 ->> 'screen'), '/album/:id', 'top screens');
reset role;
select * from finish();
rollback;

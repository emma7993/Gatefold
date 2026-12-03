-- Block & report from the app.
begin;
select no_plan();
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'ana@example.com'),
  ('00000000-0000-0000-0000-0000000000b2', 'beto@example.com');
update public.profiles set username = 'ana' where id = '00000000-0000-0000-0000-0000000000a1';
update public.profiles set username = 'beto' where id = '00000000-0000-0000-0000-0000000000b2';
set local role authenticated;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
select is((select public.follow_user('00000000-0000-0000-0000-0000000000a1')), 'following', 'beto follows ana');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
select lives_ok($$ insert into public.reports (target_type, target_id, reason) values ('profile', '00000000-0000-0000-0000-0000000000b2', 'spam') $$, 'ana reports beto');
select throws_ok($$ insert into public.reports (target_type, target_id, reason) values ('profile', '00000000-0000-0000-0000-0000000000b2', 'spam otra vez') $$, '23505', null, 'no duplicate open report');
select throws_ok($$ select * from public.reports_inbox $$, '42501', null, 'reports inbox is team-only');
select lives_ok($$ insert into public.blocks (blocker_id, blocked_id) values (auth.uid(), '00000000-0000-0000-0000-0000000000b2') $$, 'ana blocks beto');
select is((select count(*)::int from public.follows), 0, 'block removes the follow');
select is((select count(*)::int from public.profiles where username = 'beto'), 0, 'blocked profile hidden');
select is((select username from public.my_blocked_profiles()), 'beto', 'but listed in my blocks');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
select is((select count(*)::int from public.my_blocked_profiles()), 0, 'beto does not see ana''s block list');
select is((select count(*)::int from public.profiles where username = 'ana'), 0, 'beto cannot see ana either');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
select lives_ok($$ delete from public.blocks where blocked_id = '00000000-0000-0000-0000-0000000000b2' $$, 'ana unblocks');
select is((select count(*)::int from public.profiles where username = 'beto'), 1, 'visible again');

reset role;
select is((select target from public.reports_inbox limit 1), '@beto', 'team sees what was reported');
select * from finish();
rollback;

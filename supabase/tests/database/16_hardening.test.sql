-- Endurecimiento: bloqueos privados, límites de uso, tamaños.
begin;
select no_plan();
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'ana@example.com'),
  ('00000000-0000-0000-0000-0000000000b2', 'beto@example.com'),
  ('00000000-0000-0000-0000-0000000000c3', 'caro@example.com');
insert into public.blocks (blocker_id, blocked_id) values ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b2');

-- Blocks: only the people involved can find out.
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c3', true);
select is(public.is_blocked_between('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b2'), false, 'a third person cannot see a block');
select throws_ok($$ select public.blocked_pair('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b2') $$, '42501', null, 'blocked_pair is not callable from the API');
select throws_ok($$ select public.hit_rate_limit('x', 'y', 1, 60) $$, '42501', null, 'rate limiter is not callable from the API');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
select is(public.is_blocked_between('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b2'), true, 'the blocked person still gets the block applied');
select is((select count(*)::int from public.profiles where id = '00000000-0000-0000-0000-0000000000a1'), 0, 'blocker profile stays hidden from the blocked person');
select throws_ok($$ update public.profiles set avatar_url = 'javascript:alert(1)' where id = '00000000-0000-0000-0000-0000000000b2' $$, '23514', null, 'avatar must be an https URL');
select lives_ok($$ update public.profiles set avatar_url = 'https://example.com/a.jpg' where id = '00000000-0000-0000-0000-0000000000b2' $$, 'https avatar is fine');
reset role;
select set_config('request.jwt.claim.sub', '', true);

-- Internal notification helper still respects blocks.
select public.notify('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b2', 'follow', null);
select is((select count(*)::int from public.notifications where recipient_id = '00000000-0000-0000-0000-0000000000a1' and actor_id = '00000000-0000-0000-0000-0000000000b2'), 0, 'no notifications across a block');

-- Anti-spam caps.
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c3', true);
select lives_ok($$ insert into public.beta_feedback (message) select 'hola ' || g from generate_series(1, 10) g $$, '10 feedback messages in an hour are fine');
select throws_ok($$ insert into public.beta_feedback (message) values ('otro') $$, '54000', null, 'the 11th in an hour is refused');
reset role;
select set_config('request.jwt.claim.sub', '', true);

-- Rate limiter.
set local role service_role;
select is(public.hit_rate_limit('t', 'k', 2, 60), true, 'hit 1 allowed');
select is(public.hit_rate_limit('t', 'k', 2, 60), true, 'hit 2 allowed');
select is(public.hit_rate_limit('t', 'k', 2, 60), false, 'hit 3 over the limit');
select is(public.hit_rate_limit('t', 'other', 2, 60), true, 'other keys are independent');
reset role;
select * from finish();
rollback;

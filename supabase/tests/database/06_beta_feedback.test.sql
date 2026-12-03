-- Beta comments: anyone signed in can send; nobody reads someone else's.
begin;
select no_plan();
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'ana@example.com'),
  ('00000000-0000-0000-0000-0000000000b2', 'beto@example.com');
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
select lives_ok($$ insert into public.beta_feedback (area, message) values ('search', 'La búsqueda tarda') $$, 'tester sends a comment');
select throws_ok($$ insert into public.beta_feedback (message) values ('') $$, '23514', null, 'empty comments rejected');
select throws_ok($$ insert into public.beta_feedback (user_id, message) values ('00000000-0000-0000-0000-0000000000b2', 'x') $$, '42501', null, 'cannot send as someone else');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
select is((select count(*)::int from public.beta_feedback), 0, 'others cannot read it');
set local role anon;
select throws_ok($$ insert into public.beta_feedback (message) values ('hola') $$, '42501', null, 'must be signed in');
select * from finish();
rollback;

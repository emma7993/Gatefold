-- Musical profile: private to its owner, consent timestamps.
begin;
select no_plan();
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'ana@example.com'),
  ('00000000-0000-0000-0000-0000000000b2', 'beto@example.com');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
select lives_ok($$ insert into public.user_taste (genres, formats, marketing_consent)
                   values ('[{"id":116,"name":"Rap/Hip Hop"}]', array['vinyl'], true) $$, 'owner saves their taste');
select isnt((select marketing_consent_at from public.user_taste), null, 'consent time recorded');
update public.user_taste set marketing_consent = false;
select is((select marketing_consent_at from public.user_taste), null, 'withdrawing consent clears it');
select throws_ok($$ insert into public.user_taste (user_id, collector) values (auth.uid(), 'maybe') $$, '23514', null, 'answers are validated');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
select is((select count(*)::int from public.user_taste), 0, 'nobody else can read it');
select throws_ok($$ insert into public.user_taste (user_id) values ('00000000-0000-0000-0000-0000000000a1') $$, '42501', null, 'nobody else can write it');
set local role anon;
select throws_ok($$ select * from public.user_taste $$, '42501', null, 'not public');
select * from finish();
rollback;

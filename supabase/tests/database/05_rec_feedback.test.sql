-- Recommendation feedback is private and one row per album (latest wins).
begin;
select no_plan();
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'ana@example.com'),
  ('00000000-0000-0000-0000-0000000000b2', 'beto@example.com');
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
select lives_ok($$ insert into public.rec_feedback (deezer_album_id, deezer_artist_id, kind) values (93038342, 6474027, 'more') $$, 'owner gives feedback');
select lives_ok($$ insert into public.rec_feedback (deezer_album_id, deezer_artist_id, kind) values (93038342, 6474027, 'less')
                   on conflict (user_id, deezer_album_id) do update set kind = excluded.kind $$, 'changing their mind updates it');
select is((select kind from public.rec_feedback), 'less', 'latest choice kept');
select throws_ok($$ insert into public.rec_feedback (deezer_album_id, kind) values (1, 'meh') $$, '23514', null, 'only more/less');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
select is((select count(*)::int from public.rec_feedback), 0, 'private to its owner');
set local role anon;
select throws_ok($$ select * from public.rec_feedback $$, '42501', null, 'not public');
select * from finish();
rollback;

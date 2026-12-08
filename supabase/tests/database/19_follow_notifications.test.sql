-- Notificaciones de lo que sigues: noticias del equipo, menciones en noticias,
-- reseñas de a quien sigues y estrenos de artistas favoritos.
begin;
select no_plan();
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e1', 'equipo@example.com'),
  ('00000000-0000-0000-0000-0000000000a1', 'ana@example.com'),
  ('00000000-0000-0000-0000-0000000000b2', 'beto@example.com'),
  ('00000000-0000-0000-0000-0000000000c3', 'caro@example.com');
update public.profiles set username = 'equipo', role = 'staff', onboarded_at = now() where id = '00000000-0000-0000-0000-0000000000e1';
update public.profiles set username = 'ana', onboarded_at = now() where id = '00000000-0000-0000-0000-0000000000a1';
update public.profiles set username = 'beto', onboarded_at = now() where id = '00000000-0000-0000-0000-0000000000b2';
update public.profiles set username = 'caro' where id = '00000000-0000-0000-0000-0000000000c3'; -- not onboarded
insert into public.follows (follower_id, followee_id) values ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b2');
insert into public.albums (id, title, artist_credit) values ('00000000-0000-0000-0000-00000000a1b1', 'OK Computer', 'Radiohead');

-- 1 · Team posts
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', true);
insert into public.posts (id, title) values ('00000000-0000-0000-0000-00000000aa01', 'Borrador');
insert into public.posts (id, title, published_at) values ('00000000-0000-0000-0000-00000000aa02', 'Programado', now() + interval '1 day');
reset role;
select is((select count(*)::int from public.notifications where type = 'post'), 0, 'drafts and scheduled posts notify nobody yet');
set local role authenticated;
update public.posts set published_at = now() - interval '1 second' where id = '00000000-0000-0000-0000-00000000aa01';
reset role;
select is((select count(*)::int from public.notifications where type = 'post'), 2, 'publishing notifies onboarded people, not the author');
set local role authenticated;
update public.posts set published_at = now() - interval '2 seconds' where id = '00000000-0000-0000-0000-00000000aa01';
reset role;
select is((select count(*)::int from public.notifications where type = 'post'), 2, 'editing the date does not notify again');
update public.posts set published_at = now() - interval '1 minute' where id = '00000000-0000-0000-0000-00000000aa02';
select is((select count(*)::int from public.notifications where type = 'post'), 4, 'a scheduled post notifies when it goes live');
select is(public.notify_due_posts(), 0, 'hourly job has nothing left');

-- 2 · Mentions in news comments
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
insert into public.post_comments (post_id, body) values ('00000000-0000-0000-0000-00000000aa01', '@ana mira esta lista, y @beto también');
reset role;
select is((select count(*)::int from public.notifications where type = 'post_mention'), 1, 'mention notifies Ana (not the author himself)');
select is((select subject_id from public.notifications where type = 'post_mention'), '00000000-0000-0000-0000-00000000aa01'::uuid, 'subject is the post');

-- 3 · Reviews by people you follow
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
insert into public.reviews (album_id, body) values ('00000000-0000-0000-0000-00000000a1b1', 'Obra maestra');
reset role;
select is((select count(*)::int from public.notifications where type = 'friend_review'), 1, 'Ana hears about Beto''s review');
select is((select recipient_id from public.notifications where type = 'friend_review'), '00000000-0000-0000-0000-0000000000a1'::uuid, 'only his follower');
delete from public.reviews;
set local role authenticated;
insert into public.reviews (album_id, body) values ('00000000-0000-0000-0000-00000000a1b1', 'Otra vez');
reset role;
select is((select count(*)::int from public.notifications where type = 'friend_review'), 1, 'no flood: one unread per author every 3 hours');

-- 4 · New releases
insert into public.user_taste (user_id, artists) values
  ('00000000-0000-0000-0000-0000000000a1', '[{"deezer_id": 399, "name": "Radiohead"}]'),
  ('00000000-0000-0000-0000-0000000000b2', '[{"deezer_id": 399, "name": "Radiohead"}, {"deezer_id": 27, "name": "Daft Punk"}]');
select is((select count(*)::int from public.favourite_artists()), 2, 'two distinct favourite artists');
select is((select deezer_id from public.favourite_artists() limit 1), 399::bigint, 'most-loved first');
select is(public.record_releases(jsonb_build_array(
  jsonb_build_object('deezer_album_id', 1001, 'deezer_artist_id', 399, 'artist_name', 'Radiohead', 'title', 'Nuevo', 'cover_url', 'https://x/y.jpg', 'record_type', 'album', 'release_date', current_date),
  jsonb_build_object('deezer_album_id', 1002, 'deezer_artist_id', 27, 'artist_name', 'Daft Punk', 'title', 'Viejo', 'record_type', 'album', 'release_date', current_date - 400))), 1, 'only recent releases are recorded');
select is((select count(*)::int from public.notifications where type = 'new_release'), 2, 'both Radiohead fans are told');
select is(public.record_releases(jsonb_build_array(
  jsonb_build_object('deezer_album_id', 1001, 'deezer_artist_id', 399, 'artist_name', 'Radiohead', 'title', 'Nuevo', 'record_type', 'album', 'release_date', current_date))), 0, 'a known release is not repeated');
select ok((select actor_id is null from public.notifications where type = 'new_release' limit 1), 'releases have no actor');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
select throws_ok($$ select public.record_releases('[]') $$, '42501', null, 'people cannot record releases');
select throws_ok($$ select public.favourite_artists() $$, '42501', null, 'nor list everyone''s favourites');
select is((select count(*)::int from public.artist_releases), 1, 'everyone can read releases');
reset role;
select * from finish();
rollback;

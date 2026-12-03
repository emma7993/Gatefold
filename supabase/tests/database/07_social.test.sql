-- Phase 5: following feed (ratings included), requests, likes, comments, notifications.
begin;
select no_plan();

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'ana@example.com'),
  ('00000000-0000-0000-0000-0000000000b2', 'beto@example.com'),
  ('00000000-0000-0000-0000-0000000000c3', 'caro@example.com');
update public.profiles set username = 'ana' where id = '00000000-0000-0000-0000-0000000000a1';
update public.profiles set username = 'beto', is_private = true where id = '00000000-0000-0000-0000-0000000000b2';
update public.profiles set username = 'caro' where id = '00000000-0000-0000-0000-0000000000c3';
insert into public.albums (id, title, artist_credit) values
  ('00000000-0000-0000-0000-00000000a1b1', 'Hasta la raíz', 'Natalia Lafourcade');

set local role authenticated;

-- Ana follows Caro (public) and asks to follow Beto (private).
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
select is((select public.follow_user('00000000-0000-0000-0000-0000000000c3')), 'following', 'follows a public account');
select is((select public.follow_user('00000000-0000-0000-0000-0000000000b2')), 'requested', 'requests a private account');

-- Caro rates from "Agregar" (no diary entry) → shows up in Ana's feed.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c3', true);
select lives_ok($$ select public.save_album(p_album_id => '00000000-0000-0000-0000-00000000a1b1', p_rating => 8::smallint) $$, 'caro rates');
select lives_ok($$ select public.save_album(p_album_id => '00000000-0000-0000-0000-00000000a1b1', p_rating => 9::smallint) $$, 'caro re-rates');
select is((select count(*)::int from public.activities where actor_id = '00000000-0000-0000-0000-0000000000c3' and verb = 'rated'), 1, 'one rated activity per album');
select lives_ok($$ select public.save_album(p_album_id => '00000000-0000-0000-0000-00000000a1b1', p_review => 'Raíces y viento.') $$, 'caro reviews');

-- Beto (private, not accepted yet) rates too.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
select lives_ok($$ select public.save_album(p_album_id => '00000000-0000-0000-0000-00000000a1b1', p_rating => 6::smallint) $$, 'beto rates');
select is((select count(*)::int from public.notifications where type = 'follow_request'), 1, 'beto sees the request');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
select is((select (meta->>'rating')::int from public.get_feed() where verb = 'rated'), 9, 'feed shows the latest rating');
select is((select count(*)::int from public.get_feed() where actor_id = '00000000-0000-0000-0000-0000000000b2'), 0, 'private account hidden before accepting');

-- Beto accepts → his activity appears, Ana is told.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
select lives_ok($$ select public.respond_follow_request('00000000-0000-0000-0000-0000000000a1', true) $$, 'beto accepts');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
select is((select count(*)::int from public.get_feed() where actor_id = '00000000-0000-0000-0000-0000000000b2' and verb = 'rated'), 1, 'accepted → visible in feed');
select is((select count(*)::int from public.notifications where type = 'follow_accepted'), 1, 'ana notified of acceptance');

-- Likes and comments notify the author; a thread notifies earlier commenters.
select lives_ok($$ insert into public.review_likes (review_id) select id from public.reviews where user_id = '00000000-0000-0000-0000-0000000000c3' $$, 'ana likes caro''s review');
select lives_ok($$ insert into public.review_comments (review_id, body) select id, '¡Qué bonito!' from public.reviews where user_id = '00000000-0000-0000-0000-0000000000c3' $$, 'ana comments');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
select lives_ok($$ insert into public.review_comments (review_id, body) select id, 'Coincido' from public.reviews where user_id = '00000000-0000-0000-0000-0000000000c3' $$, 'beto comments');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c3', true);
select is((select count(*)::int from public.notifications where type in ('review_like', 'review_comment')), 3, 'author: 1 like + 2 comments');
select throws_ok($$ update public.review_comments set body = 'x' $$, '42501', null, 'comments are not editable');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
select is((select count(*)::int from public.notifications where type = 'review_comment'), 1, 'earlier commenter notified of reply');
select is((select count(*)::int from public.review_comments), 2, 'comments readable');

-- Ana deletes her comment → its notification to the author goes away.
select lives_ok($$ delete from public.review_comments where user_id = '00000000-0000-0000-0000-0000000000a1' $$, 'ana deletes her comment');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c3', true);
select is((select count(*)::int from public.notifications where type = 'review_comment' and actor_id = '00000000-0000-0000-0000-0000000000a1'), 0, 'its notification is gone');
select lives_ok($$ select public.mark_notifications_read() $$, 'marks read');
select is((select count(*)::int from public.notifications where read_at is null), 0, 'all read');

-- Clearing a rating removes it from the feed.
select lives_ok($$ select public.save_album(p_album_id => '00000000-0000-0000-0000-00000000a1b1', p_clear_rating => true) $$, 'caro clears rating');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
select is((select count(*)::int from public.get_feed() where actor_id = '00000000-0000-0000-0000-0000000000c3' and verb = 'rated'), 0, 'rating gone from feed');

select * from finish();
rollback;

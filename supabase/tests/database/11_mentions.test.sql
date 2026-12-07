-- @menciones en reseñas y comentarios.
begin;
select no_plan();

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'ana@example.com'),
  ('00000000-0000-0000-0000-0000000000b2', 'beto@example.com'),
  ('00000000-0000-0000-0000-0000000000c3', 'caro@example.com'),
  ('00000000-0000-0000-0000-0000000000d4', 'dani@example.com');
update public.profiles set username = 'ana' where id = '00000000-0000-0000-0000-0000000000a1';
update public.profiles set username = 'beto', is_private = true where id = '00000000-0000-0000-0000-0000000000b2';
update public.profiles set username = 'caro' where id = '00000000-0000-0000-0000-0000000000c3';
update public.profiles set username = 'dani' where id = '00000000-0000-0000-0000-0000000000d4';
insert into public.follows (follower_id, followee_id) values ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b2');
insert into public.albums (id, title, artist_credit) values
  ('00000000-0000-0000-0000-00000000a1b1', 'Hasta la raíz', 'Natalia Lafourcade');

select is(public.mentioned_usernames('Hola @Ana y @ana, escribe a x@caro.com o @no'), '{ana}', 'parses mentions, skips emails and short names');

set local role authenticated;

-- Caro (public) reviews mentioning Ana, herself and someone who doesn't exist.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c3', true);
select lives_ok($$ select public.save_album(p_album_id => '00000000-0000-0000-0000-00000000a1b1', p_rating => 9::smallint, p_review => 'Para @ana, de @caro y @fantasma') $$, 'caro reviews');
reset role;
select is((select count(*)::int from public.notifications where type = 'mention' and recipient_id = '00000000-0000-0000-0000-0000000000a1'), 1, 'ana is notified');
select is((select count(*)::int from public.notifications where type = 'mention'), 1, 'no self-mention, no ghosts');

-- Editing: only newly mentioned people are notified.
update public.reviews set body = 'Para @ana y @dani' where user_id = '00000000-0000-0000-0000-0000000000c3';
update public.reviews set body = 'Para @ana y @dani.' where user_id = '00000000-0000-0000-0000-0000000000c3';
select is((select count(*)::int from public.notifications where type = 'mention' and recipient_id = '00000000-0000-0000-0000-0000000000d4'), 1, 'dani notified once after edits');
select is((select count(*)::int from public.notifications where type = 'mention' and recipient_id = '00000000-0000-0000-0000-0000000000a1'), 1, 'ana not notified again');

-- Ana comments on Caro's review mentioning her: one mention, no duplicate "commented".
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
select lives_ok($$ insert into public.review_comments (review_id, user_id, body)
  select id, auth.uid(), '¡Gracias @caro!' from public.reviews where user_id = '00000000-0000-0000-0000-0000000000c3' $$, 'ana comments');
reset role;
select is((select count(*)::int from public.notifications where recipient_id = '00000000-0000-0000-0000-0000000000c3' and actor_id = '00000000-0000-0000-0000-0000000000a1' and type = 'mention'), 1, 'caro gets a mention');
select is((select count(*)::int from public.notifications where recipient_id = '00000000-0000-0000-0000-0000000000c3' and actor_id = '00000000-0000-0000-0000-0000000000a1' and type = 'review_comment'), 0, 'instead of a plain comment notification');

-- Beto is private: only people who follow him hear about his mentions.
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
select lives_ok($$ insert into public.review_comments (review_id, user_id, body)
  select id, auth.uid(), '@ana @dani escuchen esto' from public.reviews where user_id = '00000000-0000-0000-0000-0000000000c3' $$, 'beto comments');
reset role;
select is((select count(*)::int from public.notifications where actor_id = '00000000-0000-0000-0000-0000000000b2' and type = 'mention' and recipient_id = '00000000-0000-0000-0000-0000000000a1'), 1, 'follower is notified');
select is((select count(*)::int from public.notifications where actor_id = '00000000-0000-0000-0000-0000000000b2' and type = 'mention' and recipient_id = '00000000-0000-0000-0000-0000000000d4'), 0, 'non-follower is not');

-- Blocked people are never notified.
insert into public.blocks (blocker_id, blocked_id) values ('00000000-0000-0000-0000-0000000000d4', '00000000-0000-0000-0000-0000000000c3');
insert into public.review_comments (review_id, user_id, body)
  select id, '00000000-0000-0000-0000-0000000000c3', 'otra vez @dani' from public.reviews where user_id = '00000000-0000-0000-0000-0000000000c3';
select is((select count(*)::int from public.notifications where type = 'mention' and recipient_id = '00000000-0000-0000-0000-0000000000d4'), 1, 'blocked: no new mention');

select * from finish();
rollback;

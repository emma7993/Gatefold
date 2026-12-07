-- Noticias: me gusta, comentarios y contadores.
begin;
select no_plan();

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e1', 'equipo@example.com'),
  ('00000000-0000-0000-0000-0000000000f2', 'lector@example.com'),
  ('00000000-0000-0000-0000-0000000000f3', 'otro@example.com');
update public.profiles set username = 'equipo', role = 'staff' where id = '00000000-0000-0000-0000-0000000000e1';
update public.profiles set username = 'lector' where id = '00000000-0000-0000-0000-0000000000f2';
update public.profiles set username = 'otro' where id = '00000000-0000-0000-0000-0000000000f3';
insert into public.posts (id, title, published_at, author_id) values
  ('00000000-0000-0000-0000-00000000aa01', 'Publicada', now() - interval '1 hour', '00000000-0000-0000-0000-0000000000e1'),
  ('00000000-0000-0000-0000-00000000aa02', 'Borrador', null, '00000000-0000-0000-0000-0000000000e1');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f2', true);
select lives_ok($$ insert into public.post_likes (post_id) values ('00000000-0000-0000-0000-00000000aa01') $$, 'reader likes a post');
select lives_ok($$ insert into public.post_comments (post_id, body) values ('00000000-0000-0000-0000-00000000aa01', '¡Buenísima lista!') $$, 'reader comments');
select throws_ok($$ insert into public.post_comments (post_id, body) values ('00000000-0000-0000-0000-00000000aa02', 'hola') $$, '42501', null, 'cannot comment a draft');
select throws_ok($$ insert into public.post_likes (post_id, user_id) values ('00000000-0000-0000-0000-00000000aa01', '00000000-0000-0000-0000-0000000000f3') $$, '42501', null, 'cannot like as someone else');
select is((select (likes_count, comments_count)::text from public.posts where id = '00000000-0000-0000-0000-00000000aa01'), '(1,1)', 'counters go up');
select throws_ok($$ update public.posts set likes_count = 999 $$, '42501', null, 'readers cannot touch counters');

-- Someone else cannot delete my comment; the team can.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f3', true);
delete from public.post_comments;
select is((select count(*)::int from public.post_comments), 1, 'others cannot delete my comment');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', true);
select lives_ok($$ update public.posts set title = 'Publicada (editada)' where id = '00000000-0000-0000-0000-00000000aa01' $$, 'team still edits posts');
delete from public.post_comments;
select is((select comments_count from public.posts where id = '00000000-0000-0000-0000-00000000aa01'), 0, 'team moderates; counter goes down');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f2', true);
delete from public.post_likes;
select is((select likes_count from public.posts where id = '00000000-0000-0000-0000-00000000aa01'), 0, 'unlike lowers the counter');

set local role anon;
select set_config('request.jwt.claim.sub', '', true);
select lives_ok($$ select count(*) from public.post_comments $$, 'anon reads comments');

select * from finish();
rollback;

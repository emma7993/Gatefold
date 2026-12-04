-- "Enviar a un amigo".
begin;
select no_plan();
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'ana@example.com'),
  ('00000000-0000-0000-0000-0000000000b2', 'beto@example.com'),
  ('00000000-0000-0000-0000-0000000000c3', 'caro@example.com');
update public.profiles set username = 'ana' where id = '00000000-0000-0000-0000-0000000000a1';
update public.profiles set username = 'beto' where id = '00000000-0000-0000-0000-0000000000b2';
update public.profiles set username = 'caro' where id = '00000000-0000-0000-0000-0000000000c3';
insert into public.albums (id, title, artist_credit) values ('00000000-0000-0000-0000-00000000a1b1', 'Re', 'Café Tacvba');
set local role authenticated;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
select is((select public.follow_user('00000000-0000-0000-0000-0000000000b2')), 'following', 'ana follows beto');
select lives_ok($$ insert into public.shares (recipient_id, kind, subject_id, message) values ('00000000-0000-0000-0000-0000000000b2', 'album', '00000000-0000-0000-0000-00000000a1b1', '¡Escúchalo!') $$, 'send to someone you follow');
select throws_ok($$ insert into public.shares (recipient_id, kind, subject_id) values ('00000000-0000-0000-0000-0000000000c3', 'album', '00000000-0000-0000-0000-00000000a1b1') $$, '42501', null, 'not to people you do not follow');
select throws_ok($$ insert into public.shares (sender_id, recipient_id, kind, subject_id) values ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-0000000000b2', 'album', '00000000-0000-0000-0000-00000000a1b1') $$, '42501', null, 'not on behalf of someone else');
select lives_ok($$ insert into public.shares (recipient_id, kind, subject_id) values ('00000000-0000-0000-0000-0000000000b2', 'shelf', auth.uid()) $$, 'send your physical collection');
select throws_ok($$ insert into public.shares (recipient_id, kind, subject_id) values ('00000000-0000-0000-0000-0000000000b2', 'playlist', auth.uid()) $$, '23514', null, 'unknown kinds rejected');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
select is((select message from public.shares where kind = 'album'), '¡Escúchalo!', 'recipient sees it');
select is((select count(*)::int from public.notifications where type = 'share'), 2, 'recipient notified');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c3', true);
select is((select count(*)::int from public.shares), 0, 'others do not see it');

-- After a block, no more sends.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
select lives_ok($$ insert into public.blocks (blocker_id, blocked_id) values (auth.uid(), '00000000-0000-0000-0000-0000000000a1') $$, 'beto blocks ana');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
select throws_ok($$ insert into public.shares (recipient_id, kind, subject_id) values ('00000000-0000-0000-0000-0000000000b2', 'album', '00000000-0000-0000-0000-00000000a1b1') $$, '42501', null, 'blocked: cannot send');

select * from finish();
rollback;

-- Mensajes: conversaciones con lo que te mandan y respuestas de texto.
begin;
select no_plan();
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'ana@example.com'),
  ('00000000-0000-0000-0000-0000000000b2', 'beto@example.com'),
  ('00000000-0000-0000-0000-0000000000c3', 'caro@example.com');
insert into public.follows (follower_id, followee_id) values ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b2');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
select lives_ok($$ insert into public.shares (recipient_id, kind, subject_id, message) values ('00000000-0000-0000-0000-0000000000b2', 'album', gen_random_uuid(), 'escúchalo') $$, 'Ana sends Beto a record (she follows him)');
select throws_ok($$ insert into public.shares (recipient_id, kind, message) values ('00000000-0000-0000-0000-0000000000b2', 'text', '   ') $$, '23514', null, 'empty text is refused');
select throws_ok($$ insert into public.shares (recipient_id, kind, subject_id, message) values ('00000000-0000-0000-0000-0000000000b2', 'text', gen_random_uuid(), 'hola') $$, '23514', null, 'text has no subject');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
select is(public.inbox_unread(), 1, 'Beto has one unread');
select is((select unread from public.inbox_threads()), 1, 'thread shows it unread');
select lives_ok($$ insert into public.shares (recipient_id, kind, message) values ('00000000-0000-0000-0000-0000000000a1', 'text', '¡Gracias!') $$, 'Beto answers although he does not follow Ana');
select lives_ok($$ select public.mark_thread_read('00000000-0000-0000-0000-0000000000a1') $$, 'mark read');
select is(public.inbox_unread(), 0, 'nothing unread after opening');
select is((select last_message from public.inbox_threads()), '¡Gracias!', 'last item is his reply');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c3', true);
select throws_ok($$ insert into public.shares (recipient_id, kind, message) values ('00000000-0000-0000-0000-0000000000b2', 'text', 'hola') $$, '42501', null, 'strangers cannot write');
select is((select count(*)::int from public.inbox_threads()), 0, 'strangers see no threads');
reset role;
select is((select count(*)::int from public.notifications where type = 'share'), 1, 'only the record made a notification, not the text');
select * from finish();
rollback;

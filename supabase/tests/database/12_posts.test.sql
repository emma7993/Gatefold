-- Noticias: everyone reads published posts; only the team writes or sees drafts.
begin;
select no_plan();

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e1', 'equipo@example.com'),
  ('00000000-0000-0000-0000-0000000000f2', 'lector@example.com');
update public.profiles set username = 'equipo', role = 'staff' where id = '00000000-0000-0000-0000-0000000000e1';
update public.profiles set username = 'lector' where id = '00000000-0000-0000-0000-0000000000f2';

-- Team member writes a published list and a draft.
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', true);
select ok(public.is_staff(), 'staff is staff');
select lives_ok($$ insert into public.posts (id, kind, title, published_at) values ('00000000-0000-0000-0000-00000000aa01'::uuid, 'list', 'Top 50 de 2026', now() - interval '1 minute') $$, 'team publishes');
select lives_ok($$ insert into public.posts (id, title) values ('00000000-0000-0000-0000-00000000aa02'::uuid, 'Borrador') $$, 'team saves a draft');
select is((select author_id from public.posts where title = 'Borrador'), '00000000-0000-0000-0000-0000000000e1'::uuid, 'author defaults to the writer');
select is((select count(*)::int from public.posts), 2, 'team sees drafts');
select lives_ok($$ update public.posts set dek = 'Lo mejor del año' where title = 'Top 50 de 2026' $$, 'team edits');

-- A regular reader.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f2', true);
select ok(not public.is_staff(), 'reader is not staff');
select is((select count(*)::int from public.posts), 1, 'reader sees only published');
select throws_ok($$ insert into public.posts (title, published_at) values ('Spam', now()) $$, '42501', null, 'reader cannot write');
update public.posts set title = 'Hackeado';
delete from public.posts;
select is((select title from public.posts limit 1), 'Top 50 de 2026', 'reader cannot edit or delete');
select throws_ok($$ update public.profiles set role = 'staff' where id = '00000000-0000-0000-0000-0000000000f2' $$, '42501', null, 'reader cannot make themselves staff');

-- Logged out.
set local role anon;
select set_config('request.jwt.claim.sub', '', true);
select is((select count(*)::int from public.posts), 1, 'anon reads published');

select * from finish();
rollback;

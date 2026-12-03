-- Profiles, private accounts, follows, blocks, column protection.
begin;
select no_plan();

-- Fixtures (as superuser) -------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000a1', 'ana@example.com',  '{"full_name":"Ana López"}'),
  ('00000000-0000-0000-0000-0000000000b2', 'beto@example.com', '{}'),
  ('00000000-0000-0000-0000-0000000000c3', 'caro@example.com', '{}');

update public.profiles set username = 'ana'  where id = '00000000-0000-0000-0000-0000000000a1';
update public.profiles set username = 'beto' where id = '00000000-0000-0000-0000-0000000000b2';
update public.profiles set username = 'caro', is_private = true where id = '00000000-0000-0000-0000-0000000000c3';

insert into public.albums (id, title, artist_credit)
values ('00000000-0000-0000-0000-00000000a1b1', 'Mañana', 'Cuco');

-- Profile creation ------------------------------------------------------------
select is((select count(*)::int from public.profiles), 3, 'auth trigger creates one profile per user');
select is((select display_name from public.profiles where username = 'ana'), 'Ana López',
          'display_name comes from OAuth full_name');

select throws_ok($$ update public.profiles set username = 'admin' where username = 'beto' $$,
                 '23514', null, 'reserved usernames are rejected');
select throws_ok($$ update public.profiles set username = 'a b' where username = 'beto' $$,
                 '23514', null, 'usernames with spaces are rejected');
update public.profiles set username = 'Beto' where id = '00000000-0000-0000-0000-0000000000b2';
select is((select username::text from public.profiles where id = '00000000-0000-0000-0000-0000000000b2'),
          'beto', 'usernames are stored lowercase');

-- Caro (private) writes something --------------------------------------------
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c3', true);
select lives_ok($$ select public.log_listen('00000000-0000-0000-0000-00000000a1b1', current_date, null, 9::smallint, 'vinyl', '{}', 'Disco precioso') $$,
                'private user can log a listen');

-- Ana is not a follower ------------------------------------------------------
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
select is((select count(*)::int from public.profiles where username = 'caro'), 1,
          'private profile header is visible');
select is((select count(*)::int from public.listens where user_id = '00000000-0000-0000-0000-0000000000c3'), 0,
          'private diary hidden from non-followers');
select is((select count(*)::int from public.reviews where user_id = '00000000-0000-0000-0000-0000000000c3'), 0,
          'private reviews hidden from non-followers');
select is((select count(*)::int from public.activities where actor_id = '00000000-0000-0000-0000-0000000000c3'), 0,
          'private activity hidden from non-followers');
select is((select ratings_count from public.album_stats where album_id = '00000000-0000-0000-0000-00000000a1b1'), 1,
          'private ratings still count in anonymous album stats');

select is(public.follow_user('00000000-0000-0000-0000-0000000000c3'), 'requested',
          'following a private account creates a request');
select throws_ok($$ insert into public.follows (follower_id, followee_id)
                    values ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000c3') $$,
                 '42501', null, 'cannot bypass requests by inserting into follows');

-- Caro accepts ---------------------------------------------------------------
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c3', true);
select is((select count(*)::int from public.notifications where type = 'follow_request'), 1,
          'target gets a follow_request notification');
select lives_ok($$ select public.respond_follow_request('00000000-0000-0000-0000-0000000000a1', true) $$,
                'target accepts the request');
select is((select count(*)::int from public.notifications where type = 'follow_request'), 0,
          'request notification disappears once answered');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
select is((select count(*)::int from public.listens where user_id = '00000000-0000-0000-0000-0000000000c3'), 1,
          'accepted follower sees the private diary');
select is((select count(*)::int from public.get_feed() where verb = 'logged'), 1, 'accepted follower gets the activity in the feed');
select is((select meta ->> 'excerpt' from public.get_feed() where verb = 'logged' limit 1), 'Disco precioso',
          'feed item carries the review excerpt');
select is((select count(*)::int from public.notifications where type = 'follow_accepted'), 1,
          'requester is told the request was accepted');

-- Beto (public, not following) -----------------------------------------------
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
select is(public.follow_user('00000000-0000-0000-0000-0000000000a1'), 'following',
          'following a public account is immediate');
select is((select followers_count from public.profiles where username = 'ana'), 1, 'followers_count updated');

-- Column protection -------------------------------------------------------------
select throws_ok($$ update public.profiles set role = 'staff' where id = auth.uid() $$,
                 '42501', null, 'users cannot change their role');
select throws_ok($$ update public.profiles set followers_count = 999 where id = auth.uid() $$,
                 '42501', null, 'users cannot change counters');
update public.profiles set bio = 'Hola' where username = 'ana';
reset role;
select is((select bio from public.profiles where username = 'ana'), null, 'users cannot edit other profiles');
set local role authenticated;

-- Blocks ----------------------------------------------------------------------
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
insert into public.blocks (blocker_id, blocked_id)
values ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b2');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
select is((select count(*)::int from public.profiles where username = 'ana'), 0, 'blocked user cannot see the blocker');
select is((select following_count from public.profiles where username = 'beto'), 0, 'blocking removes follows');
select throws_ok($$ select public.follow_user('00000000-0000-0000-0000-0000000000a1') $$,
                 '42501', null, 'blocked user cannot follow again');

-- Going public accepts pending requests --------------------------------------
reset role;
update public.profiles set is_private = true where username = 'beto';
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c3', true);
select is(public.follow_user('00000000-0000-0000-0000-0000000000b2'), 'requested', 'request to private beto');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
update public.profiles set is_private = false where id = auth.uid();
select is((select count(*)::int from public.follows
           where follower_id = '00000000-0000-0000-0000-0000000000c3'
             and followee_id = '00000000-0000-0000-0000-0000000000b2'), 1,
          'switching to public accepts pending requests');

-- Anonymous (public web) -------------------------------------------------------
set local role anon;
select set_config('request.jwt.claim.sub', '', true);
select is((select count(*)::int from public.listens where user_id = '00000000-0000-0000-0000-0000000000c3'), 0,
          'anon cannot see a private diary');
select throws_ok($$ select public.follow_user('00000000-0000-0000-0000-0000000000a1') $$,
                 '42501', null, 'anon cannot call write RPCs');

select * from finish();
rollback;

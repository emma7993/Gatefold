-- Diary + stats, collections, shelf privacy, notifications, catalog protection.
begin;
select no_plan();

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'ana@example.com'),
  ('00000000-0000-0000-0000-0000000000b2', 'beto@example.com');
update public.profiles set username = 'ana'  where id = '00000000-0000-0000-0000-0000000000a1';
update public.profiles set username = 'beto' where id = '00000000-0000-0000-0000-0000000000b2';

insert into public.albums (id, title, artist_credit) values
  ('00000000-0000-0000-0000-00000000a1b1', 'Mañana', 'Cuco'),
  ('00000000-0000-0000-0000-00000000a1b2', 'Loveless', 'My Bloody Valentine');
insert into public.releases (id, album_id, format, barcode) values
  ('00000000-0000-0000-0000-0000000e1e01', '00000000-0000-0000-0000-00000000a1b2', 'vinyl', '5099902893624');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);

-- Catalog is read-only for users ----------------------------------------------
select throws_ok($$ select * from public.catalog_search_cache $$, '42501', null,
                 'search cache is private to the Edge Functions');
select throws_ok($$ insert into public.albums (title, artist_credit) values ('Fake', 'Nobody') $$,
                 '42501', null, 'users cannot write the catalog');
select is((select count(*)::int from public.search_albums('manana cuco')), 1,
          'search ignores accents and case');
select is((select title from public.search_albums('lovles') limit 1), 'Loveless', 'search tolerates typos');

-- Diary + ratings + stats -----------------------------------------------------
select lives_ok($$ select public.log_listen('00000000-0000-0000-0000-00000000a1b2', '2026-11-01', null, 8::smallint, 'streaming', array['Shoegaze', ' shoegaze ', ''], null) $$,
                'first listen');
select is((select is_relisten from public.listens order by created_at limit 1), false, 'first listen is not a relisten');
select is((select tags from public.listens limit 1), array['shoegaze'], 'tags are trimmed, lowercased, deduped');
select lives_ok($$ select public.log_listen('00000000-0000-0000-0000-00000000a1b2', '2026-11-20', null, 10::smallint, 'vinyl', '{}', 'Mejor en vinilo.') $$,
                'second listen with review');
select is((select count(*)::int from public.listens where is_relisten), 1, 'second listen is detected as relisten');
select is((select value from public.ratings where album_id = '00000000-0000-0000-0000-00000000a1b2'), 10::smallint,
          'current rating is the latest one');
select results_eq(
  $$ select ratings_count, ratings_sum, ratings_hist[10], ratings_hist[8], listens_count, reviews_count
     from public.album_stats where album_id = '00000000-0000-0000-0000-00000000a1b2' $$,
  $$ values (1, 10, 1, 0, 2, 1) $$,
  'stats count one rating per user and move the histogram');
select is((select public.album_average(s) from public.album_stats s
           where album_id = '00000000-0000-0000-0000-00000000a1b2'), 5.00, 'average on 0.5–5 scale');
select is((select count(*)::int from public.activities where actor_id = auth.uid() and verb = 'logged'), 2,
          'one activity per listen (rating + review do not add more)');
select throws_ok($$ insert into public.ratings (user_id, album_id, value) values (auth.uid(), '00000000-0000-0000-0000-00000000a1b1', 11) $$,
                 '23514', null, 'ratings above 5 stars are rejected');

-- Notifications on likes ----------------------------------------------------------
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
insert into public.review_likes (review_id) select id from public.reviews limit 1;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
select is((select likes_count from public.reviews limit 1), 1, 'likes_count updated');
select is((select count(*)::int from public.notifications where type = 'review_like'), 1, 'author notified of like');
insert into public.review_likes (review_id) select id from public.reviews limit 1;
select is((select count(*)::int from public.notifications where actor_id = auth.uid()), 0, 'no self-notifications');

-- Collections -----------------------------------------------------------------
insert into public.collections (id, title) values ('00000000-0000-0000-0000-00000000c011', 'Shoegaze esencial');
insert into public.collections (id, title, visibility) values ('00000000-0000-0000-0000-00000000c012', 'Shoegaze Esencial!', 'private');
select results_eq($$ select slug from public.collections order by created_at, slug $$,
                  $$ values ('shoegaze-esencial'), ('shoegaze-esencial-2') $$,
                  'slugs are accent-free and unique per owner');
insert into public.collection_albums (collection_id, album_id, position) values
  ('00000000-0000-0000-0000-00000000c011', '00000000-0000-0000-0000-00000000a1b2', 'a0'),
  ('00000000-0000-0000-0000-00000000c011', '00000000-0000-0000-0000-00000000a1b1', 'a1'),
  ('00000000-0000-0000-0000-00000000c012', '00000000-0000-0000-0000-00000000a1b1', 'a0');
select is((select items_count from public.collections where id = '00000000-0000-0000-0000-00000000c011'), 2, 'items_count');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
select is((select count(*)::int from public.collections where owner_id = '00000000-0000-0000-0000-0000000000a1'), 1,
          'others see only non-private collections');
select is((select count(*)::int from public.collection_albums where collection_id = '00000000-0000-0000-0000-00000000c012'), 0,
          'albums of a private collection are hidden');
select throws_ok($$ insert into public.collection_albums (collection_id, album_id, position)
                    values ('00000000-0000-0000-0000-00000000c011', '00000000-0000-0000-0000-00000000a1b1', 'b0') $$,
                 '42501', null, 'others cannot add albums to my collection');

-- Shelf ---------------------------------------------------------------------------
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
insert into public.shelf_items (id, album_id, release_id, format, media_condition, added_via) values
  ('00000000-0000-0000-0000-00000005e1f1', '00000000-0000-0000-0000-00000000a1b2',
   '00000000-0000-0000-0000-0000000e1e01', 'vinyl', 'NM', 'barcode');
insert into public.shelf_items_private (item_id, price_paid, purchased_where)
values ('00000000-0000-0000-0000-00000005e1f1', 650, 'Tianguis del Chopo');
select throws_ok($$ insert into public.shelf_items (album_id, release_id, format)
                    values ('00000000-0000-0000-0000-00000000a1b1', '00000000-0000-0000-0000-0000000e1e01', 'vinyl') $$,
                 '23514', null, 'edition must belong to the same album');
select is((select collectors_count from public.album_stats where album_id = '00000000-0000-0000-0000-00000000a1b2'), 1,
          'collectors_count');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
select is((select count(*)::int from public.shelf_items where user_id = '00000000-0000-0000-0000-0000000000a1'), 1,
          'public shelf is visible');
select is((select count(*)::int from public.shelf_items_private), 0, 'purchase data is never visible to others');
select throws_ok($$ insert into public.shelf_items_private (item_id, user_id, price_paid)
                    values ('00000000-0000-0000-0000-00000005e1f1', auth.uid(), 1) $$,
                 '23514', null, 'cannot attach private data to someone else''s copy');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
update public.profiles set shelf_public = false where id = auth.uid();
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
select is((select count(*)::int from public.shelf_items where user_id = '00000000-0000-0000-0000-0000000000a1'), 0,
          'hidden shelf is not visible');
select is((select count(*)::int from public.activities where verb = 'added_to_shelf'), 0,
          'hidden shelf activity leaves the feed');

-- Deleting cleans up the feed ----------------------------------------------------
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
delete from public.listens where user_id = auth.uid();
select is((select count(*)::int from public.activities where verb = 'logged'), 0,
          'deleting listens removes their activities');
select is((select count(*)::int from public.reviews), 1, 'review survives without its listen');

select * from finish();
rollback;

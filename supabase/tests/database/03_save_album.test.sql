-- "Agregar a colección": save_album / album_state.
begin;
select no_plan();

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'ana@example.com'),
  ('00000000-0000-0000-0000-0000000000b2', 'beto@example.com');
update public.profiles set username = 'ana' where id = '00000000-0000-0000-0000-0000000000a1';
update public.profiles set username = 'beto' where id = '00000000-0000-0000-0000-0000000000b2';

insert into public.albums (id, title, artist_credit) values
  ('00000000-0000-0000-0000-00000000a1b1', 'Hasta la raíz', 'Natalia Lafourcade'),
  ('00000000-0000-0000-0000-00000000a1b2', 'Re', 'Café Tacvba');
insert into public.releases (id, album_id, format, barcode) values
  ('00000000-0000-0000-0000-0000000e1e01', '00000000-0000-0000-0000-00000000a1b1', 'cd', '888750733320'),
  ('00000000-0000-0000-0000-0000000e1e02', '00000000-0000-0000-0000-00000000a1b1', 'vinyl', '889854000000');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);

-- First save: rating, review, new collection, physical CD from a barcode scan
select lives_ok($$
  select public.save_album(
    p_album_id => '00000000-0000-0000-0000-00000000a1b1',
    p_rating => 9::smallint,
    p_review => 'Un disco para regresar a casa.',
    p_listen_later => false,
    p_formats => array['cd']::public.media_format[],
    p_release_id => '00000000-0000-0000-0000-0000000e1e01',
    p_new_collection => 'Discos de mi vida',
    p_collection_ids => '{}'::uuid[]
  ) $$, 'first save works');

select is((select value from public.ratings where album_id = '00000000-0000-0000-0000-00000000a1b1'), 9::smallint, 'rating saved');
select is((select count(*)::int from public.collections where owner_id = auth.uid() and kind = 'custom'), 1, 'new collection created');
select is((select count(*)::int from public.collection_albums ca join public.collections c on c.id = ca.collection_id
           where c.title = 'Discos de mi vida'), 1, 'album added to the new collection');
select results_eq($$ select format::text, release_id from public.shelf_items where user_id = auth.uid() $$,
                  $$ values ('cd', '00000000-0000-0000-0000-0000000e1e01'::uuid) $$,
                  'CD on the shelf, linked to the scanned edition');
select is((select count(*)::int from public.listens), 0, 'no diary entry unless asked');

-- Saving again with the same choices never duplicates
select lives_ok($$
  select public.save_album(
    p_album_id => '00000000-0000-0000-0000-00000000a1b1',
    p_formats => array['cd']::public.media_format[],
    p_collection_ids => (select array_agg(id) from public.collections where owner_id = auth.uid() and kind = 'custom')
  ) $$, 'second save works');
select is((select count(*)::int from public.collection_albums where album_id = '00000000-0000-0000-0000-00000000a1b1'), 1,
          'still once in the collection');
select is((select count(*)::int from public.shelf_items where album_id = '00000000-0000-0000-0000-00000000a1b1'), 1,
          'still one CD on the shelf');

-- album_state tells the sheet where it already is
select is((select jsonb_path_query_first(public.album_state('00000000-0000-0000-0000-00000000a1b1'),
           '$.collections[*] ? (@.has_album == true).title') #>> '{}'), 'Discos de mi vida',
          'album_state lists the collection that holds it');
select is((public.album_state('00000000-0000-0000-0000-00000000a1b1') -> 'formats'), '["cd"]'::jsonb, 'album_state lists formats');
select is((public.album_state('00000000-0000-0000-0000-00000000a1b1') -> 'review' ->> 'body'), 'Un disco para regresar a casa.',
          'album_state returns my review');

-- Update: edit review in place, swap CD for vinyl, leave the collection, log a listen
select lives_ok($$
  select public.save_album(
    p_album_id => '00000000-0000-0000-0000-00000000a1b1',
    p_review => 'Ahora en vinilo.',
    p_formats => array['vinyl']::public.media_format[],
    p_collection_ids => '{}'::uuid[],
    p_log_listen => true,
    p_listened_on => '2026-11-30'
  ) $$, 'update works');
select is((select count(*)::int from public.reviews where user_id = auth.uid()), 1, 'review updated, not duplicated');
select is((select body from public.reviews where user_id = auth.uid()), 'Ahora en vinilo.', 'review text updated');
select results_eq($$ select format::text from public.shelf_items where user_id = auth.uid() $$, $$ values ('vinyl') $$, 'shelf now holds the vinyl');
select is((select count(*)::int from public.collection_albums where album_id = '00000000-0000-0000-0000-00000000a1b1'), 0,
          'removed from the unchecked collection');
select results_eq($$ select listened_on, rating from public.listens where user_id = auth.uid() $$,
                  $$ values ('2026-11-30'::date, 9::smallint) $$, 'diary entry carries the current rating');

-- Por escuchar
select lives_ok($$ select public.save_album(p_album_id => '00000000-0000-0000-0000-00000000a1b2', p_listen_later => true) $$, 'rate later');
select lives_ok($$ select public.save_album(p_album_id => '00000000-0000-0000-0000-00000000a1b2', p_listen_later => true) $$, 'rate later again');
select results_eq($$ select c.title, c.visibility::text, count(ca.*)::int from public.collections c
                    left join public.collection_albums ca on ca.collection_id = c.id
                    where c.owner_id = auth.uid() and c.kind = 'listen_later' group by c.title, c.visibility $$,
                  $$ values ('Escuchar después', 'private', 1) $$, 'one private "Escuchar después" with the album once');
select lives_ok($$ select public.save_album(p_album_id => '00000000-0000-0000-0000-00000000a1b2', p_rating => 8::smallint, p_listen_later => false) $$,
                'rating it later takes it out of the queue');
select is((select count(*)::int from public.collection_albums ca join public.collections c on c.id = ca.collection_id where c.kind = 'listen_later'), 0,
          'queue is empty');

-- Others can't see or touch my private queue
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
select is((select count(*)::int from public.collections where kind = 'listen_later'), 0, 'my "Por escuchar" is private');
select is((public.album_state('00000000-0000-0000-0000-00000000a1b1') -> 'formats'), '[]'::jsonb, 'album_state is per person');

set local role anon;
select throws_ok($$ select public.save_album('00000000-0000-0000-0000-00000000a1b1') $$, '42501', null, 'anon cannot save');

select * from finish();
rollback;

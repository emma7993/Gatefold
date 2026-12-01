-- Local development seed (supabase db reset). Catalog rows only; real albums
-- arrive through the catalog Edge Functions (MusicBrainz) in the next block.
insert into public.albums (title, artist_credit, primary_type, release_date, release_date_precision, genres) values
  ('Re', 'Café Tacvba', 'album', '1994-01-01', 'year', '{rock en español,alternative}'),
  ('Hasta la Raíz', 'Natalia Lafourcade', 'album', '2015-03-17', 'day', '{pop,folk}'),
  ('El Mal Querer', 'Rosalía', 'album', '2018-11-02', 'day', '{flamenco,pop}'),
  ('Kind of Blue', 'Miles Davis', 'album', '1959-08-17', 'day', '{jazz,modal jazz}')
on conflict do nothing;

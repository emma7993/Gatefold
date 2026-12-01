-- Gatefold · 02 · music catalog (shared; written only by Edge Functions / service role)
--
-- album   = MusicBrainz release group (the work: ratings, reviews, collections)
-- release = MusicBrainz/Discogs release (a concrete edition: the shelf)

create table public.artists (
  id              uuid primary key default gen_random_uuid(),
  mbid            uuid unique,
  discogs_id      integer unique,
  name            text not null,
  sort_name       text,
  disambiguation  text,
  image_url       text,
  last_synced_at  timestamptz,
  created_at      timestamptz not null default now()
);

create table public.albums (
  id                      uuid primary key default gen_random_uuid(),
  mbid                    uuid unique,
  discogs_master_id       integer unique,
  title                   text not null,
  artist_credit           text not null,
  primary_type            public.album_primary_type not null default 'album',
  secondary_types         text[] not null default '{}',
  release_date            date,
  release_date_precision  public.date_precision,
  cover_url               text,
  cover_thumb_url         text,
  genres                  text[] not null default '{}',
  canonical_release_id    uuid,  -- FK added after releases exists
  tracklist               jsonb not null default '[]'::jsonb,
  search_text             text generated always as
                            (public.normalize_text(title || ' ' || artist_credit)) stored,
  last_synced_at          timestamptz,
  created_at              timestamptz not null default now()
);

create index albums_search_trgm on public.albums using gin (search_text extensions.gin_trgm_ops);
create index albums_release_date on public.albums (release_date desc nulls last);

create table public.album_artists (
  album_id     uuid not null references public.albums on delete cascade,
  artist_id    uuid not null references public.artists on delete cascade,
  position     smallint not null default 0,
  join_phrase  text not null default '',
  primary key (album_id, position)
);
create index album_artists_artist on public.album_artists (artist_id);

create table public.releases (
  id                  uuid primary key default gen_random_uuid(),
  album_id            uuid not null references public.albums on delete cascade,
  mbid                uuid unique,
  discogs_release_id  integer unique,
  title               text,
  format              public.media_format not null default 'other',
  format_detail       text,
  variant             text,
  country             text,
  label               text,
  catalog_number      text,
  barcode             text,
  release_date        date,
  last_synced_at      timestamptz,
  created_at          timestamptz not null default now()
);
create index releases_album   on public.releases (album_id);
create index releases_barcode on public.releases (barcode) where barcode is not null;

alter table public.albums
  add constraint albums_canonical_release_fk
  foreign key (canonical_release_id) references public.releases on delete set null;

create table public.album_links (
  album_id            uuid not null references public.albums on delete cascade,
  platform            public.platform not null,
  url                 text not null check (url ~ '^https://'),
  external_id         text,
  source              public.link_source not null,
  is_search_fallback  boolean not null default false,
  checked_at          timestamptz not null default now(),
  primary key (album_id, platform)
);

create table public.album_stats (
  album_id          uuid primary key references public.albums on delete cascade,
  ratings_count     integer not null default 0,
  ratings_sum       integer not null default 0,
  ratings_hist      integer[] not null default array[0,0,0,0,0,0,0,0,0,0],
  listens_count     integer not null default 0,
  reviews_count     integer not null default 0,
  collectors_count  integer not null default 0,
  updated_at        timestamptz not null default now()
);

-- Average on the 0.5–5 scale, rounded to 2 decimals (null if no ratings).
create or replace function public.album_average(s public.album_stats)
returns numeric
language sql immutable
set search_path = ''
as $$
  select case when s.ratings_count = 0 then null
              else round(s.ratings_sum::numeric / s.ratings_count / 2, 2) end
$$;

create or replace function public.create_album_stats()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  insert into public.album_stats (album_id) values (new.id) on conflict do nothing;
  return new;
end $$;

create trigger albums_create_stats
after insert on public.albums
for each row execute function public.create_album_stats();

-- Local search over cached albums (accent/case-insensitive, typo-tolerant).
-- word_similarity matches the query against the closest substring of
-- "title + artist", so "lovles" finds "Loveless My Bloody Valentine".
create or replace function public.search_albums(q text, max_results integer default 20)
returns setof public.albums
language sql stable
set search_path = ''
set pg_trgm.word_similarity_threshold = 0.4
as $$
  select a.*
  from public.albums a
  where public.normalize_text(q) operator(extensions.<%) a.search_text
  order by extensions.word_similarity(public.normalize_text(q), a.search_text) desc,
           a.release_date desc nulls last
  limit least(greatest(max_results, 1), 50)
$$;

-- RLS: everyone reads, only service_role (bypasses RLS) writes.
alter table public.artists       enable row level security;
alter table public.albums        enable row level security;
alter table public.album_artists enable row level security;
alter table public.releases      enable row level security;
alter table public.album_links   enable row level security;
alter table public.album_stats   enable row level security;

create policy "catalog readable" on public.artists       for select using (true);
create policy "catalog readable" on public.albums        for select using (true);
create policy "catalog readable" on public.album_artists for select using (true);
create policy "catalog readable" on public.releases      for select using (true);
create policy "catalog readable" on public.album_links   for select using (true);
create policy "catalog readable" on public.album_stats   for select using (true);

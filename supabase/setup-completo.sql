-- Gatefold · instalación completa para el SQL Editor de Supabase
-- Generado de supabase/migrations. Pégalo completo y presiona Run (una sola vez).


-- ===== 20261201000100_base.sql =====
-- Gatefold · 01 · extensions, enums and shared helpers

create extension if not exists citext   with schema extensions;
create extension if not exists pg_trgm  with schema extensions;
create extension if not exists unaccent with schema extensions;

-- unaccent() is STABLE, so it cannot be used in generated columns or indexes.
-- This wrapper pins the dictionary and is safe to mark IMMUTABLE.
create or replace function public.normalize_text(t text)
returns text
language sql immutable parallel safe
set search_path = ''
as $$
  select lower(extensions.unaccent('extensions.unaccent'::regdictionary, coalesce(t, '')))
$$;

create or replace function public.slugify(t text)
returns text
language sql immutable parallel safe
set search_path = ''
as $$
  select coalesce(
    nullif(trim(both '-' from regexp_replace(public.normalize_text(t), '[^a-z0-9]+', '-', 'g')), ''),
    'coleccion'
  )
$$;

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Enums ----------------------------------------------------------------------

create type public.platform as enum
  ('spotify', 'apple_music', 'amazon_music', 'youtube_music', 'deezer', 'tidal');

create type public.album_primary_type as enum ('album', 'ep', 'single', 'broadcast', 'other');
create type public.date_precision     as enum ('year', 'month', 'day');
create type public.media_format       as enum ('vinyl', 'cd', 'cassette', 'digital', 'other');
create type public.link_source        as enum ('musicbrainz', 'deezer_api', 'itunes_api', 'odesli', 'manual', 'search');
create type public.listened_via       as enum ('streaming', 'vinyl', 'cd', 'cassette', 'other');
create type public.visibility         as enum ('public', 'unlisted', 'private');
create type public.shelf_status       as enum ('owned', 'wishlist');
create type public.grade              as enum ('M', 'NM', 'VG+', 'VG', 'G+', 'G', 'F', 'P');
create type public.added_via          as enum ('search', 'barcode', 'photo', 'import');
create type public.user_role          as enum ('user', 'curator', 'staff');
create type public.report_target      as enum ('review', 'comment', 'collection', 'profile');
create type public.report_status      as enum ('open', 'actioned', 'dismissed');

create type public.activity_verb as enum
  ('logged', 'created_collection', 'added_to_collection', 'added_to_shelf', 'added_to_wishlist', 'followed');

create type public.notification_type as enum
  ('follow', 'follow_request', 'follow_accepted', 'review_like', 'review_comment', 'collection_like');

-- ===== 20261201000200_catalog.sql =====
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

-- ===== 20261201000300_profiles_social.sql =====
-- Gatefold · 03 · profiles, private accounts, follows, blocks, reports, Top 4

create or replace function public.is_reserved_username(name text)
returns boolean
language sql immutable
set search_path = ''
as $$
  select lower(name) = any (array[
    'admin','administrador','api','app','album','albums','artist','artista','auth','gatefold','gate-fold','bside','b-side',
    'coleccion','colecciones','collection','collections','estante','shelf','feed','help','ayuda',
    'login','logout','me','yo','new','nuevo','notifications','review','resena','search','buscar',
    'settings','ajustes','soporte','support','staff','u','user','usuario','www','web','root'
  ])
$$;

create table public.profiles (
  id                  uuid primary key references auth.users on delete cascade,
  username            extensions.citext unique
                        check (username::text ~ '^[a-z0-9_.]{3,20}$'
                               and not public.is_reserved_username(username::text)),
  display_name        text check (char_length(display_name) <= 50),
  bio                 text check (char_length(bio) <= 300),
  avatar_url          text,
  location            text check (char_length(location) <= 60),
  preferred_platform  public.platform,
  is_private          boolean not null default false,
  shelf_public        boolean not null default true,
  role                public.user_role not null default 'user',
  locale              text not null default 'es-MX',
  followers_count     integer not null default 0,
  following_count     integer not null default 0,
  onboarded_at        timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create trigger profiles_touch before update on public.profiles
for each row execute function public.touch_updated_at();

create or replace function public.lowercase_username()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.username is not null then
    new.username := lower(new.username::text);
  end if;
  return new;
end $$;

create trigger profiles_lowercase_username before insert or update of username on public.profiles
for each row execute function public.lowercase_username();

-- Every new auth user gets an (unfinished) profile. The app sends them to
-- onboarding until username is set.
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    left(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'), 50)
  );
  return new;
end $$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- Social graph -----------------------------------------------------------------

create table public.follows (
  follower_id  uuid not null references public.profiles on delete cascade,
  followee_id  uuid not null references public.profiles on delete cascade,
  created_at   timestamptz not null default now(),
  primary key (follower_id, followee_id),
  check (follower_id <> followee_id)
);
create index follows_followee on public.follows (followee_id, created_at desc);

create table public.follow_requests (
  requester_id  uuid not null references public.profiles on delete cascade,
  target_id     uuid not null references public.profiles on delete cascade,
  created_at    timestamptz not null default now(),
  primary key (requester_id, target_id),
  check (requester_id <> target_id)
);
create index follow_requests_target on public.follow_requests (target_id, created_at desc);

create table public.blocks (
  blocker_id  uuid not null references public.profiles on delete cascade,
  blocked_id  uuid not null references public.profiles on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index blocks_blocked on public.blocks (blocked_id);

create table public.reports (
  id           uuid primary key default gen_random_uuid(),
  reporter_id  uuid not null references public.profiles on delete cascade default auth.uid(),
  target_type  public.report_target not null,
  target_id    uuid not null,
  reason       text not null check (char_length(reason) between 1 and 1000),
  status       public.report_status not null default 'open',
  created_at   timestamptz not null default now()
);

create table public.profile_favorites (
  user_id   uuid not null references public.profiles on delete cascade,
  position  smallint not null check (position between 1 and 4),
  album_id  uuid not null references public.albums on delete cascade,
  primary key (user_id, position),
  unique (user_id, album_id)
);

-- Visibility helpers (security definer: they read follows/blocks without RLS).

create or replace function public.is_blocked_between(a uuid, b uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select a is not null and b is not null and exists (
    select 1 from public.blocks
    where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a)
  )
$$;

-- Can the current viewer see the CONTENT (diary, reviews, collections, shelf,
-- Top 4) of `owner`? Profile headers are visible to anyone not blocked.
create or replace function public.can_see_user(owner uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select
    owner = auth.uid()
    or (
      not public.is_blocked_between(auth.uid(), owner)
      and (
        not coalesce((select p.is_private from public.profiles p where p.id = owner), false)
        or exists (select 1 from public.follows f
                   where f.follower_id = auth.uid() and f.followee_id = owner)
      )
    )
$$;

-- Counters ---------------------------------------------------------------------

create or replace function public.follows_counters()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    update public.profiles set followers_count = followers_count + 1 where id = new.followee_id;
    update public.profiles set following_count = following_count + 1 where id = new.follower_id;
  else
    update public.profiles set followers_count = greatest(followers_count - 1, 0) where id = old.followee_id;
    update public.profiles set following_count = greatest(following_count - 1, 0) where id = old.follower_id;
  end if;
  return null;
end $$;

create trigger follows_counters after insert or delete on public.follows
for each row execute function public.follows_counters();

-- Going public accepts every pending request.
create or replace function public.accept_requests_when_public()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if old.is_private and not new.is_private then
    insert into public.follows (follower_id, followee_id)
    select requester_id, target_id from public.follow_requests where target_id = new.id
    on conflict do nothing;
    delete from public.follow_requests where target_id = new.id;
  end if;
  return null;
end $$;

create trigger profiles_went_public after update of is_private on public.profiles
for each row execute function public.accept_requests_when_public();

-- Blocking cuts every tie in both directions.
create or replace function public.apply_block()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  delete from public.follows
   where (follower_id = new.blocker_id and followee_id = new.blocked_id)
      or (follower_id = new.blocked_id and followee_id = new.blocker_id);
  delete from public.follow_requests
   where (requester_id = new.blocker_id and target_id = new.blocked_id)
      or (requester_id = new.blocked_id and target_id = new.blocker_id);
  return null;
end $$;

create trigger blocks_apply after insert on public.blocks
for each row execute function public.apply_block();

-- RPCs -------------------------------------------------------------------------

create or replace function public.is_username_available(name text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select lower(name) ~ '^[a-z0-9_.]{3,20}$'
     and not public.is_reserved_username(name)
     and not exists (select 1 from public.profiles where username = lower(name)::extensions.citext)
$$;

-- Follow someone. Returns 'following' or 'requested'.
create or replace function public.follow_user(target uuid)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  target_private boolean;
begin
  if me is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if me = target then raise exception 'cannot follow yourself' using errcode = '22023'; end if;
  if public.is_blocked_between(me, target) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  select is_private into target_private from public.profiles where id = target;
  if not found then raise exception 'profile not found' using errcode = 'P0002'; end if;

  if exists (select 1 from public.follows where follower_id = me and followee_id = target) then
    return 'following';
  end if;

  if target_private then
    insert into public.follow_requests (requester_id, target_id) values (me, target)
    on conflict do nothing;
    return 'requested';
  end if;

  insert into public.follows (follower_id, followee_id) values (me, target);
  return 'following';
end $$;

-- respond_follow_request(): see migration 07 (it also sends a notification).

-- Replace the whole Top 4 at once (order = position).
create or replace function public.set_favorites(album_ids uuid[])
returns void
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if coalesce(array_length(album_ids, 1), 0) > 4 then
    raise exception 'Top 4 admits at most 4 albums' using errcode = '22023';
  end if;
  delete from public.profile_favorites where user_id = auth.uid();
  insert into public.profile_favorites (user_id, position, album_id)
  select auth.uid(), ord::smallint, id
  from unnest(album_ids) with ordinality as t(id, ord);
end $$;

-- RLS --------------------------------------------------------------------------

alter table public.profiles          enable row level security;
alter table public.follows           enable row level security;
alter table public.follow_requests   enable row level security;
alter table public.blocks            enable row level security;
alter table public.reports           enable row level security;
alter table public.profile_favorites enable row level security;

create policy "profiles: visible unless blocked" on public.profiles
  for select using (not public.is_blocked_between(auth.uid(), id));
create policy "profiles: owner updates" on public.profiles
  for update using (id = auth.uid()) with check (id = auth.uid());

-- Users can only touch their own editable columns (not role or counters).
revoke update on public.profiles from anon, authenticated;
grant update (username, display_name, bio, avatar_url, location, preferred_platform,
              is_private, shelf_public, locale, onboarded_at)
  on public.profiles to authenticated;

create policy "follows: visible" on public.follows
  for select using (
    follower_id = auth.uid() or followee_id = auth.uid()
    or (public.can_see_user(follower_id) and public.can_see_user(followee_id))
  );
-- Inserts go through follow_user(); deleting = unfollow or remove a follower.
create policy "follows: unfollow or remove follower" on public.follows
  for delete using (follower_id = auth.uid() or followee_id = auth.uid());

create policy "follow_requests: parties see" on public.follow_requests
  for select using (requester_id = auth.uid() or target_id = auth.uid());
create policy "follow_requests: cancel or reject" on public.follow_requests
  for delete using (requester_id = auth.uid() or target_id = auth.uid());

create policy "blocks: own" on public.blocks
  for select using (blocker_id = auth.uid());
create policy "blocks: create own" on public.blocks
  for insert with check (blocker_id = auth.uid());
create policy "blocks: remove own" on public.blocks
  for delete using (blocker_id = auth.uid());

create policy "reports: create own" on public.reports
  for insert with check (reporter_id = auth.uid());
create policy "reports: see own" on public.reports
  for select using (reporter_id = auth.uid());
revoke update, delete on public.reports from anon, authenticated;

create policy "favorites: visible" on public.profile_favorites
  for select using (public.can_see_user(user_id));
create policy "favorites: owner writes" on public.profile_favorites
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());


-- ===== 20261201000400_diary.sql =====
-- Gatefold · 04 · ratings, diary (listens), reviews, likes, comments
--
-- Rating values are integers 1..10 (half stars): 7 = 3.5 stars.

create table public.ratings (
  user_id     uuid not null references public.profiles on delete cascade default auth.uid(),
  album_id    uuid not null references public.albums on delete cascade,
  value       smallint not null check (value between 1 and 10),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (user_id, album_id)
);
create index ratings_album on public.ratings (album_id);

create trigger ratings_touch before update on public.ratings
for each row execute function public.touch_updated_at();

create table public.listens (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles on delete cascade default auth.uid(),
  album_id      uuid not null references public.albums on delete cascade,
  listened_on   date not null default current_date,
  is_relisten   boolean not null default false,
  rating        smallint check (rating between 1 and 10),
  listened_via  public.listened_via,
  tags          text[] not null default '{}'
                  check (cardinality(tags) <= 10),
  created_at    timestamptz not null default now()
);
create index listens_user_date on public.listens (user_id, listened_on desc, created_at desc);
create index listens_album on public.listens (album_id);

create table public.reviews (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.profiles on delete cascade default auth.uid(),
  album_id        uuid not null references public.albums on delete cascade,
  listen_id       uuid unique references public.listens on delete set null,
  body            text not null check (char_length(body) between 1 and 10000),
  likes_count     integer not null default 0,
  comments_count  integer not null default 0,
  created_at      timestamptz not null default now(),
  edited_at       timestamptz
);
create index reviews_album_popular on public.reviews (album_id, likes_count desc, created_at desc);
create index reviews_user on public.reviews (user_id, created_at desc);

create table public.review_likes (
  user_id     uuid not null references public.profiles on delete cascade default auth.uid(),
  review_id   uuid not null references public.reviews on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (user_id, review_id)
);
create index review_likes_review on public.review_likes (review_id);

create table public.review_comments (
  id          uuid primary key default gen_random_uuid(),
  review_id   uuid not null references public.reviews on delete cascade,
  user_id     uuid not null references public.profiles on delete cascade default auth.uid(),
  body        text not null check (char_length(body) between 1 and 2000),
  created_at  timestamptz not null default now()
);
create index review_comments_review on public.review_comments (review_id, created_at);

-- Integrity: a review's listen must belong to the same user and album.
create or replace function public.check_review_listen()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.listen_id is not null and not exists (
    select 1 from public.listens l
    where l.id = new.listen_id and l.user_id = new.user_id and l.album_id = new.album_id
  ) then
    raise exception 'listen does not match review' using errcode = '23514';
  end if;
  if tg_op = 'UPDATE' and new.body is distinct from old.body then
    new.edited_at := now();
  end if;
  return new;
end $$;

create trigger reviews_check_listen before insert or update on public.reviews
for each row execute function public.check_review_listen();

-- album_stats maintenance ------------------------------------------------------

create or replace function public.ratings_stats()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    update public.album_stats
       set ratings_count = ratings_count - 1,
           ratings_sum   = ratings_sum - old.value,
           ratings_hist[old.value] = ratings_hist[old.value] - 1,
           updated_at    = now()
     where album_id = old.album_id;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    insert into public.album_stats (album_id) values (new.album_id) on conflict do nothing;
    update public.album_stats
       set ratings_count = ratings_count + 1,
           ratings_sum   = ratings_sum + new.value,
           ratings_hist[new.value] = ratings_hist[new.value] + 1,
           updated_at    = now()
     where album_id = new.album_id;
  end if;
  return null;
end $$;

create trigger ratings_stats after insert or update of value or delete on public.ratings
for each row execute function public.ratings_stats();

create or replace function public.count_stats()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  delta integer := case when tg_op = 'INSERT' then 1 else -1 end;
  album uuid := case when tg_op = 'INSERT' then new.album_id else old.album_id end;
begin
  if tg_table_name = 'listens' then
    update public.album_stats set listens_count = greatest(listens_count + delta, 0), updated_at = now()
     where album_id = album;
  elsif tg_table_name = 'reviews' then
    update public.album_stats set reviews_count = greatest(reviews_count + delta, 0), updated_at = now()
     where album_id = album;
  end if;
  return null;
end $$;

create trigger listens_stats after insert or delete on public.listens
for each row execute function public.count_stats();
create trigger reviews_stats after insert or delete on public.reviews
for each row execute function public.count_stats();

create or replace function public.review_counters()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  delta integer := case when tg_op = 'INSERT' then 1 else -1 end;
  rid uuid := case when tg_op = 'INSERT' then new.review_id else old.review_id end;
begin
  if tg_table_name = 'review_likes' then
    update public.reviews set likes_count = greatest(likes_count + delta, 0) where id = rid;
  else
    update public.reviews set comments_count = greatest(comments_count + delta, 0) where id = rid;
  end if;
  return null;
end $$;

create trigger review_likes_count after insert or delete on public.review_likes
for each row execute function public.review_counters();
create trigger review_comments_count after insert or delete on public.review_comments
for each row execute function public.review_counters();

-- The "Registrar" sheet: one call logs the listen, updates the current rating
-- and (optionally) attaches a review. Runs with the caller's permissions.
create or replace function public.log_listen(
  p_album_id      uuid,
  p_listened_on   date default current_date,
  p_is_relisten   boolean default null,
  p_rating        smallint default null,
  p_listened_via  public.listened_via default null,
  p_tags          text[] default '{}',
  p_review        text default null
)
returns public.listens
language plpgsql
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  result public.listens;
begin
  if me is null then raise exception 'not authenticated' using errcode = '28000'; end if;

  insert into public.listens (user_id, album_id, listened_on, is_relisten, rating, listened_via, tags)
  values (
    me, p_album_id, coalesce(p_listened_on, current_date),
    coalesce(p_is_relisten,
             exists (select 1 from public.listens where user_id = me and album_id = p_album_id)),
    p_rating, p_listened_via,
    coalesce((select array_agg(distinct lower(trim(t))) from unnest(p_tags) t where trim(t) <> ''), '{}')
  )
  returning * into result;

  if p_rating is not null then
    insert into public.ratings (user_id, album_id, value) values (me, p_album_id, p_rating)
    on conflict (user_id, album_id) do update set value = excluded.value;
  end if;

  if nullif(trim(p_review), '') is not null then
    insert into public.reviews (user_id, album_id, listen_id, body)
    values (me, p_album_id, result.id, trim(p_review));
  end if;

  return result;
end $$;

-- RLS --------------------------------------------------------------------------

alter table public.ratings         enable row level security;
alter table public.listens         enable row level security;
alter table public.reviews         enable row level security;
alter table public.review_likes    enable row level security;
alter table public.review_comments enable row level security;

create policy "ratings: visible" on public.ratings
  for select using (public.can_see_user(user_id));
create policy "ratings: owner writes" on public.ratings
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "listens: visible" on public.listens
  for select using (public.can_see_user(user_id));
create policy "listens: owner writes" on public.listens
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "reviews: visible" on public.reviews
  for select using (public.can_see_user(user_id));
create policy "reviews: owner writes" on public.reviews
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke update on public.reviews from anon, authenticated;
grant update (body) on public.reviews to authenticated;

create policy "review_likes: visible" on public.review_likes
  for select using (exists (select 1 from public.reviews r where r.id = review_id));
create policy "review_likes: like what you can see" on public.review_likes
  for insert with check (
    user_id = auth.uid()
    and exists (select 1 from public.reviews r
                where r.id = review_id and not public.is_blocked_between(auth.uid(), r.user_id))
  );
create policy "review_likes: unlike" on public.review_likes
  for delete using (user_id = auth.uid());

create policy "review_comments: visible" on public.review_comments
  for select using (
    exists (select 1 from public.reviews r where r.id = review_id)
    and not public.is_blocked_between(auth.uid(), user_id)
  );
create policy "review_comments: comment what you can see" on public.review_comments
  for insert with check (
    user_id = auth.uid()
    and exists (select 1 from public.reviews r
                where r.id = review_id and not public.is_blocked_between(auth.uid(), r.user_id))
  );
-- Authors delete their comments; review owners can delete comments on their review.
create policy "review_comments: delete" on public.review_comments
  for delete using (
    user_id = auth.uid()
    or exists (select 1 from public.reviews r where r.id = review_id and r.user_id = auth.uid())
  );
revoke update on public.review_comments from anon, authenticated;

-- ===== 20261201000500_collections.sql =====
-- Gatefold · 05 · Colecciones: user-curated groups of full albums
-- (formerly "carpetas" in the proposal). The physical collection is the
-- "estante" (shelf), see migration 06.

create table public.collections (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null references public.profiles on delete cascade default auth.uid(),
  title        text not null check (char_length(title) between 1 and 100),
  slug         text not null,
  description  text check (char_length(description) <= 2000),
  visibility   public.visibility not null default 'public',
  is_ranked    boolean not null default false,
  items_count  integer not null default 0,
  likes_count  integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (owner_id, slug)
);
create index collections_owner on public.collections (owner_id, updated_at desc);

create trigger collections_touch before update on public.collections
for each row execute function public.touch_updated_at();

-- slug from title, unique per owner: "shoegaze-esencial", "shoegaze-esencial-2"…
create or replace function public.collections_set_slug()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  base text;
  candidate text;
  n integer := 1;
begin
  if tg_op = 'UPDATE' and new.title = old.title then
    return new;
  end if;
  base := left(public.slugify(new.title), 60);
  candidate := base;
  while exists (select 1 from public.collections
                where owner_id = new.owner_id and slug = candidate and id <> new.id) loop
    n := n + 1;
    candidate := base || '-' || n;
  end loop;
  new.slug := candidate;
  return new;
end $$;

create trigger collections_slug before insert or update of title on public.collections
for each row execute function public.collections_set_slug();

create table public.collection_albums (
  id             uuid primary key default gen_random_uuid(),
  collection_id  uuid not null references public.collections on delete cascade,
  album_id       uuid not null references public.albums on delete cascade,
  -- fractional index ("a0", "a0V"…) generated client-side; moving one album
  -- rewrites one row. Sort by (position, id).
  position       text collate "C" not null,
  note           text check (char_length(note) <= 1000),
  added_by       uuid references public.profiles on delete set null default auth.uid(),
  created_at     timestamptz not null default now(),
  unique (collection_id, album_id)
);
create index collection_albums_order on public.collection_albums (collection_id, position, id);
create index collection_albums_album on public.collection_albums (album_id);

create table public.collection_likes (
  user_id        uuid not null references public.profiles on delete cascade default auth.uid(),
  collection_id  uuid not null references public.collections on delete cascade,
  created_at     timestamptz not null default now(),
  primary key (user_id, collection_id)
);
create index collection_likes_collection on public.collection_likes (collection_id);

create or replace function public.collection_counters()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  delta integer := case when tg_op = 'INSERT' then 1 else -1 end;
  cid uuid := case when tg_op = 'INSERT' then new.collection_id else old.collection_id end;
begin
  if tg_table_name = 'collection_albums' then
    update public.collections set items_count = greatest(items_count + delta, 0), updated_at = now()
     where id = cid;
  else
    update public.collections set likes_count = greatest(likes_count + delta, 0) where id = cid;
  end if;
  return null;
end $$;

create trigger collection_albums_count after insert or delete on public.collection_albums
for each row execute function public.collection_counters();
create trigger collection_likes_count after insert or delete on public.collection_likes
for each row execute function public.collection_counters();

-- Readable collection = owner, or (public/unlisted and owner's content visible).
-- "unlisted" is excluded from profile listings by the app, but readable by link.
create or replace function public.can_read_collection(c uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.collections x
    where x.id = c
      and (x.owner_id = auth.uid()
           or (x.visibility <> 'private' and public.can_see_user(x.owner_id)))
  )
$$;

alter table public.collections       enable row level security;
alter table public.collection_albums enable row level security;
alter table public.collection_likes  enable row level security;

create policy "collections: readable" on public.collections
  for select using (public.can_read_collection(id));
create policy "collections: owner writes" on public.collections
  for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());
revoke update on public.collections from anon, authenticated;
grant update (title, description, visibility, is_ranked) on public.collections to authenticated;

create policy "collection_albums: readable" on public.collection_albums
  for select using (public.can_read_collection(collection_id));
create policy "collection_albums: owner writes" on public.collection_albums
  for all using (exists (select 1 from public.collections c
                         where c.id = collection_id and c.owner_id = auth.uid()))
  with check (exists (select 1 from public.collections c
                      where c.id = collection_id and c.owner_id = auth.uid()));

create policy "collection_likes: visible" on public.collection_likes
  for select using (public.can_read_collection(collection_id));
create policy "collection_likes: like readable" on public.collection_likes
  for insert with check (user_id = auth.uid() and public.can_read_collection(collection_id));
create policy "collection_likes: unlike" on public.collection_likes
  for delete using (user_id = auth.uid());

-- ===== 20261201000600_shelf.sql =====
-- Gatefold · 06 · Estante: the user's physical (and digital) copies + wishlist

create table public.shelf_items (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references public.profiles on delete cascade default auth.uid(),
  album_id          uuid not null references public.albums on delete cascade,
  release_id        uuid references public.releases on delete set null,
  status            public.shelf_status not null default 'owned',
  format            public.media_format not null,
  edition_note      text check (char_length(edition_note) <= 300),
  media_condition   public.grade,
  sleeve_condition  public.grade,
  notes             text check (char_length(notes) <= 2000),
  added_via         public.added_via not null default 'search',
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index shelf_items_user on public.shelf_items (user_id, status, created_at desc);
create index shelf_items_album on public.shelf_items (album_id) where status = 'owned';

create trigger shelf_items_touch before update on public.shelf_items
for each row execute function public.touch_updated_at();

-- A release, when given, must be an edition of the same album.
create or replace function public.check_shelf_release()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.release_id is not null and not exists (
    select 1 from public.releases r where r.id = new.release_id and r.album_id = new.album_id
  ) then
    raise exception 'release does not belong to album' using errcode = '23514';
  end if;
  return new;
end $$;

create trigger shelf_items_check before insert or update of release_id, album_id on public.shelf_items
for each row execute function public.check_shelf_release();

-- Private purchase data: separate table so RLS can hide it completely.
create table public.shelf_items_private (
  item_id          uuid primary key references public.shelf_items on delete cascade,
  user_id          uuid not null references public.profiles on delete cascade default auth.uid(),
  purchased_on     date,
  purchased_where  text check (char_length(purchased_where) <= 200),
  price_paid       numeric(10, 2) check (price_paid >= 0),
  currency         char(3) not null default 'MXN',
  private_notes    text check (char_length(private_notes) <= 2000)
);

create or replace function public.check_shelf_private_owner()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from public.shelf_items s where s.id = new.item_id and s.user_id = new.user_id) then
    raise exception 'item does not belong to user' using errcode = '23514';
  end if;
  return new;
end $$;

create trigger shelf_items_private_check before insert or update on public.shelf_items_private
for each row execute function public.check_shelf_private_owner();

-- "Lo tienen N personas" = distinct users owning at least one copy.
create or replace function public.shelf_collectors()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  albums uuid[];
begin
  albums := array_remove(array[
    case when tg_op <> 'INSERT' then old.album_id end,
    case when tg_op <> 'DELETE' then new.album_id end
  ], null);
  update public.album_stats s
     set collectors_count = (select count(distinct user_id) from public.shelf_items i
                             where i.album_id = s.album_id and i.status = 'owned'),
         updated_at = now()
   where s.album_id = any (albums);
  return null;
end $$;

create trigger shelf_items_collectors after insert or update of status, album_id or delete on public.shelf_items
for each row execute function public.shelf_collectors();

create or replace function public.can_see_shelf(owner uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select owner = auth.uid()
      or (public.can_see_user(owner)
          and coalesce((select shelf_public from public.profiles where id = owner), false))
$$;

alter table public.shelf_items         enable row level security;
alter table public.shelf_items_private enable row level security;

create policy "shelf: visible" on public.shelf_items
  for select using (public.can_see_shelf(user_id));
create policy "shelf: owner writes" on public.shelf_items
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "shelf private: owner only" on public.shelf_items_private
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on public.shelf_items_private from anon;

-- ===== 20261201000700_activity_notifications.sql =====
-- Gatefold · 07 · activity feed, notifications, push tokens
-- Activities and notifications are written ONLY by triggers (security definer).

create table public.activities (
  id              bigint generated always as identity primary key,
  actor_id        uuid not null references public.profiles on delete cascade,
  verb            public.activity_verb not null,
  album_id        uuid references public.albums on delete cascade,
  subject_id      uuid not null,         -- listen / review / shelf item / collection / profile
  target_user_id  uuid references public.profiles on delete cascade,
  meta            jsonb not null default '{}'::jsonb,
  is_public       boolean not null default true,
  created_at      timestamptz not null default now()
);
create index activities_actor on public.activities (actor_id, created_at desc, id desc);
create index activities_subject on public.activities (subject_id);

create table public.notifications (
  id            bigint generated always as identity primary key,
  recipient_id  uuid not null references public.profiles on delete cascade,
  actor_id      uuid not null references public.profiles on delete cascade,
  type          public.notification_type not null,
  subject_id    uuid,
  read_at       timestamptz,
  created_at    timestamptz not null default now()
);
create index notifications_recipient on public.notifications (recipient_id, created_at desc);

create table public.push_tokens (
  token       text primary key,
  user_id     uuid not null references public.profiles on delete cascade default auth.uid(),
  platform    text not null check (platform in ('ios', 'android', 'web')),
  updated_at  timestamptz not null default now()
);
create index push_tokens_user on public.push_tokens (user_id);

-- Helpers ----------------------------------------------------------------------

create or replace function public.notify(recipient uuid, actor uuid, kind public.notification_type, subject uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if recipient is null or recipient = actor or public.is_blocked_between(recipient, actor) then
    return;
  end if;
  insert into public.notifications (recipient_id, actor_id, type, subject_id)
  values (recipient, actor, kind, subject);
end $$;
revoke execute on function public.notify(uuid, uuid, public.notification_type, uuid) from public, anon, authenticated;

create or replace function public.excerpt(t text)
returns text
language sql immutable
set search_path = ''
as $$
  select case when char_length(t) > 280 then left(t, 277) || '…' else t end
$$;

-- Diary → feed -----------------------------------------------------------------

create or replace function public.activity_from_listen()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.activities (actor_id, verb, album_id, subject_id, meta)
    values (new.user_id, 'logged', new.album_id, new.id,
            jsonb_strip_nulls(jsonb_build_object(
              'rating', new.rating, 'is_relisten', new.is_relisten,
              'listened_via', new.listened_via, 'listened_on', new.listened_on)));
  elsif tg_op = 'UPDATE' then
    update public.activities
       set meta = (meta - 'rating' - 'is_relisten' - 'listened_via' - 'listened_on')
                  || jsonb_strip_nulls(jsonb_build_object(
                       'rating', new.rating, 'is_relisten', new.is_relisten,
                       'listened_via', new.listened_via, 'listened_on', new.listened_on))
     where subject_id = new.id and verb = 'logged';
  else
    delete from public.activities where subject_id = old.id;
  end if;
  return null;
end $$;

create trigger listens_activity after insert or update or delete on public.listens
for each row execute function public.activity_from_listen();

-- A review rides on its listen's activity ("escuchó, calificó y reseñó").
-- A review without a listen gets its own 'logged' activity.
create or replace function public.activity_from_review()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    delete from public.activities where subject_id = old.id;
    if old.listen_id is not null then
      update public.activities set meta = meta - 'review_id' - 'excerpt'
       where subject_id = old.listen_id and verb = 'logged';
    end if;
    return null;
  end if;

  if new.listen_id is not null then
    update public.activities
       set meta = meta || jsonb_build_object('review_id', new.id, 'excerpt', public.excerpt(new.body))
     where subject_id = new.listen_id and verb = 'logged';
  elsif tg_op = 'INSERT' then
    insert into public.activities (actor_id, verb, album_id, subject_id, meta)
    values (new.user_id, 'logged', new.album_id, new.id,
            jsonb_build_object('review_id', new.id, 'excerpt', public.excerpt(new.body)));
  else
    update public.activities set meta = meta || jsonb_build_object('excerpt', public.excerpt(new.body))
     where subject_id = new.id;
  end if;
  return null;
end $$;

create trigger reviews_activity after insert or update of body or delete on public.reviews
for each row execute function public.activity_from_review();

-- Shelf → feed -----------------------------------------------------------------

create or replace function public.activity_from_shelf()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    delete from public.activities where subject_id = old.id;
  elsif tg_op = 'INSERT' then
    insert into public.activities (actor_id, verb, album_id, subject_id, meta, is_public)
    values (new.user_id,
            case new.status when 'owned' then 'added_to_shelf'::public.activity_verb
                            else 'added_to_wishlist'::public.activity_verb end,
            new.album_id, new.id, jsonb_build_object('format', new.format),
            coalesce((select shelf_public from public.profiles where id = new.user_id), false));
  elsif new.status <> old.status and new.status = 'owned' then
    -- moved from wishlist to owned: "¡lo consiguió!"
    update public.activities set verb = 'added_to_shelf', created_at = now()
     where subject_id = new.id;
  end if;
  return null;
end $$;

create trigger shelf_activity after insert or update of status or delete on public.shelf_items
for each row execute function public.activity_from_shelf();

create or replace function public.shelf_visibility_to_activities()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  update public.activities set is_public = new.shelf_public
   where actor_id = new.id and verb in ('added_to_shelf', 'added_to_wishlist');
  return null;
end $$;

create trigger profiles_shelf_visibility after update of shelf_public on public.profiles
for each row when (old.shelf_public is distinct from new.shelf_public)
execute function public.shelf_visibility_to_activities();

-- Collections → feed -----------------------------------------------------------

create or replace function public.activity_from_collection()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.activities (actor_id, verb, subject_id, meta, is_public)
    values (new.owner_id, 'created_collection', new.id,
            jsonb_build_object('title', new.title), new.visibility = 'public');
  elsif tg_op = 'UPDATE' then
    update public.activities
       set is_public = (new.visibility = 'public'),
           meta = case when verb = 'created_collection'
                       then meta || jsonb_build_object('title', new.title) else meta end
     where subject_id = new.id;
  else
    delete from public.activities where subject_id = old.id;
  end if;
  return null;
end $$;

create trigger collections_activity after insert or update of title, visibility or delete on public.collections
for each row execute function public.activity_from_collection();

-- Adding albums to a brand-new collection would flood the feed, so only
-- additions made >10 minutes after creation produce an activity.
create or replace function public.activity_from_collection_album()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  c public.collections;
begin
  if tg_op = 'DELETE' then
    delete from public.activities
     where subject_id = old.collection_id and verb = 'added_to_collection' and album_id = old.album_id;
    return null;
  end if;
  select * into c from public.collections where id = new.collection_id;
  if c.created_at < now() - interval '10 minutes' then
    insert into public.activities (actor_id, verb, album_id, subject_id, meta, is_public)
    values (coalesce(new.added_by, c.owner_id), 'added_to_collection', new.album_id, c.id,
            jsonb_build_object('title', c.title), c.visibility = 'public');
  end if;
  return null;
end $$;

create trigger collection_albums_activity after insert or delete on public.collection_albums
for each row execute function public.activity_from_collection_album();

-- Social → feed + notifications ------------------------------------------------

create or replace function public.on_follow_change()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.activities (actor_id, verb, subject_id, target_user_id)
    values (new.follower_id, 'followed', new.followee_id, new.followee_id);
    perform public.notify(new.followee_id, new.follower_id, 'follow', new.follower_id);
  else
    delete from public.activities
     where actor_id = old.follower_id and verb = 'followed' and target_user_id = old.followee_id;
    delete from public.notifications
     where recipient_id = old.followee_id and actor_id = old.follower_id and type = 'follow';
  end if;
  return null;
end $$;

create trigger follows_side_effects after insert or delete on public.follows
for each row execute function public.on_follow_change();

create or replace function public.on_follow_request_change()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform public.notify(new.target_id, new.requester_id, 'follow_request', new.requester_id);
  else
    delete from public.notifications
     where recipient_id = old.target_id and actor_id = old.requester_id and type = 'follow_request';
  end if;
  return null;
end $$;

create trigger follow_requests_side_effects after insert or delete on public.follow_requests
for each row execute function public.on_follow_request_change();

-- Accepting a request also tells the requester.
create or replace function public.respond_follow_request(requester uuid, accept boolean)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  delete from public.follow_requests where requester_id = requester and target_id = me;
  if not found then raise exception 'request not found' using errcode = 'P0002'; end if;
  if accept then
    insert into public.follows (follower_id, followee_id) values (requester, me)
    on conflict do nothing;
    perform public.notify(requester, me, 'follow_accepted', me);
  end if;
end $$;

create or replace function public.on_like_or_comment()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  owner uuid;
begin
  if tg_table_name = 'review_likes' then
    if tg_op = 'INSERT' then
      select user_id into owner from public.reviews where id = new.review_id;
      perform public.notify(owner, new.user_id, 'review_like', new.review_id);
    else
      delete from public.notifications
       where actor_id = old.user_id and type = 'review_like' and subject_id = old.review_id;
    end if;
  elsif tg_table_name = 'review_comments' then
    if tg_op = 'INSERT' then
      select user_id into owner from public.reviews where id = new.review_id;
      perform public.notify(owner, new.user_id, 'review_comment', new.review_id);
    end if;
  elsif tg_table_name = 'collection_likes' then
    if tg_op = 'INSERT' then
      select owner_id into owner from public.collections where id = new.collection_id;
      perform public.notify(owner, new.user_id, 'collection_like', new.collection_id);
    else
      delete from public.notifications
       where actor_id = old.user_id and type = 'collection_like' and subject_id = old.collection_id;
    end if;
  end if;
  return null;
end $$;

create trigger review_likes_notify after insert or delete on public.review_likes
for each row execute function public.on_like_or_comment();
create trigger review_comments_notify after insert on public.review_comments
for each row execute function public.on_like_or_comment();
create trigger collection_likes_notify after insert or delete on public.collection_likes
for each row execute function public.on_like_or_comment();

-- Feed -------------------------------------------------------------------------
-- Activity of the people I follow, newest first, keyset-paginated.
-- PostgREST can embed on it: rpc('get_feed').select('*, actor:profiles!actor_id(*), album:albums(*)')
create or replace function public.get_feed(
  before_created_at timestamptz default null,
  before_id bigint default null,
  page_size integer default 30
)
returns setof public.activities
language sql stable
set search_path = ''
as $$
  select a.*
  from public.activities a
  join public.follows f on f.followee_id = a.actor_id and f.follower_id = auth.uid()
  where a.is_public
    and (before_created_at is null or (a.created_at, a.id) < (before_created_at, before_id))
  order by a.created_at desc, a.id desc
  limit least(greatest(page_size, 1), 100)
$$;

create or replace function public.mark_notifications_read()
returns void
language sql
set search_path = ''
as $$
  update public.notifications set read_at = now()
  where recipient_id = auth.uid() and read_at is null
$$;

-- RLS --------------------------------------------------------------------------

alter table public.activities    enable row level security;
alter table public.notifications enable row level security;
alter table public.push_tokens   enable row level security;

create policy "activities: visible" on public.activities
  for select using (actor_id = auth.uid() or (is_public and public.can_see_user(actor_id)));
revoke insert, update, delete on public.activities from anon, authenticated;

create policy "notifications: recipient reads" on public.notifications
  for select using (recipient_id = auth.uid() and not public.is_blocked_between(recipient_id, actor_id));
create policy "notifications: recipient marks read" on public.notifications
  for update using (recipient_id = auth.uid()) with check (recipient_id = auth.uid());
create policy "notifications: recipient deletes" on public.notifications
  for delete using (recipient_id = auth.uid());
revoke insert, update on public.notifications from anon, authenticated;
grant update (read_at) on public.notifications to authenticated;

create policy "push_tokens: owner" on public.push_tokens
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ===== 20261201000800_grants_storage.sql =====
-- Gatefold · 08 · function grants + storage buckets

-- Postgres grants EXECUTE to PUBLIC by default. Write RPCs are for signed-in
-- users only; anon (the public web pages) only gets read helpers.
revoke execute on function
  public.follow_user(uuid),
  public.respond_follow_request(uuid, boolean),
  public.set_favorites(uuid[]),
  public.log_listen(uuid, date, boolean, smallint, public.listened_via, text[], text),
  public.mark_notifications_read(),
  public.get_feed(timestamptz, bigint, integer)
from public, anon;

grant execute on function
  public.follow_user(uuid),
  public.respond_follow_request(uuid, boolean),
  public.set_favorites(uuid[]),
  public.log_listen(uuid, date, boolean, smallint, public.listened_via, text[], text),
  public.mark_notifications_read(),
  public.get_feed(timestamptz, bigint, integer)
to authenticated, service_role;

-- Avatars: public read, each user writes only inside "<their uid>/".
-- Guarded so the migration also runs on a plain Postgres in local tests.
do $$
begin
  if to_regclass('storage.buckets') is null then
    raise notice 'storage schema not present, skipping buckets';
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('avatars', 'avatars', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
  on conflict (id) do nothing;

  execute $p$
    create policy "avatars: public read" on storage.objects
      for select using (bucket_id = 'avatars')
  $p$;
  execute $p$
    create policy "avatars: owner writes" on storage.objects
      for insert to authenticated
      with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)
  $p$;
  execute $p$
    create policy "avatars: owner updates" on storage.objects
      for update to authenticated
      using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)
  $p$;
  execute $p$
    create policy "avatars: owner deletes" on storage.objects
      for delete to authenticated
      using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)
  $p$;
end $$;

-- ===== 20261201000900_explicit_table_grants.sql =====
-- Gatefold · 09 · explicit table privileges
--
-- Newer Supabase projects no longer grant SELECT/INSERT/UPDATE/DELETE on new
-- tables to anon/authenticated automatically (only TRUNCATE, REFERENCES,
-- TRIGGER, MAINTAIN). Every table therefore states its privileges here; RLS
-- policies still decide WHICH rows each role sees or changes.

grant usage on schema public to anon, authenticated, service_role;

-- Edge Functions run as service_role (bypasses RLS, still needs privileges).
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Readable by everyone, including the public web pages (anon) ----------------
grant select on
  public.artists, public.albums, public.album_artists, public.releases,
  public.album_links, public.album_stats,
  public.profiles, public.follows, public.profile_favorites,
  public.ratings, public.listens, public.reviews, public.review_likes, public.review_comments,
  public.collections, public.collection_albums, public.collection_likes,
  public.shelf_items, public.activities
to anon, authenticated;

-- Signed-in users only ---------------------------------------------------------
grant select on
  public.follow_requests, public.blocks, public.reports,
  public.shelf_items_private, public.notifications, public.push_tokens
to authenticated;

-- profiles: only editable columns (role and counters stay protected)
grant update (username, display_name, bio, avatar_url, location, preferred_platform,
              is_private, shelf_public, locale, onboarded_at)
  on public.profiles to authenticated;

-- social graph: inserts go through follow_user(); users can only remove
grant delete on public.follows, public.follow_requests to authenticated;
grant insert, delete on public.blocks to authenticated;
grant insert on public.reports to authenticated;
grant insert, update, delete on public.profile_favorites to authenticated;

-- diary
grant insert, update, delete on public.ratings, public.listens to authenticated;
grant insert, delete on public.reviews to authenticated;
grant update (body) on public.reviews to authenticated;
grant insert, delete on public.review_likes, public.review_comments to authenticated;

-- collections
grant insert, delete on public.collections to authenticated;
grant update (title, description, visibility, is_ranked) on public.collections to authenticated;
grant insert, update, delete on public.collection_albums to authenticated;
grant insert, delete on public.collection_likes to authenticated;

-- shelf
grant insert, update, delete on public.shelf_items, public.shelf_items_private to authenticated;

-- notifications & push
grant delete on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
grant insert, update, delete on public.push_tokens to authenticated;

-- Functions used inside RLS policies or called from the app must be executable
-- by the calling role.
grant execute on function
  public.normalize_text(text), public.slugify(text),
  public.is_blocked_between(uuid, uuid), public.can_see_user(uuid),
  public.can_read_collection(uuid), public.can_see_shelf(uuid),
  public.is_reserved_username(text), public.is_username_available(text),
  public.search_albums(text, integer), public.album_average(public.album_stats),
  public.excerpt(text)
to anon, authenticated, service_role;

-- ===== 20261201001000_catalog_search_cache.sql =====
-- Gatefold · 10 · cache of MusicBrainz searches (Edge Functions only)

create table public.catalog_search_cache (
  q           text primary key,       -- normalized query
  results     jsonb not null,
  fetched_at  timestamptz not null default now()
);

alter table public.catalog_search_cache enable row level security;
-- No policies: only service_role (Edge Functions) reads and writes it.
grant all on public.catalog_search_cache to service_role;

-- ===== 20261202000100_save_album.sql =====
-- Gatefold · 11 · "Agregar a colección": one save for rating, review,
-- collections (no duplicates), physical copies and "Por escuchar".

create type public.collection_kind as enum ('custom', 'listen_later');

alter table public.collections
  add column kind public.collection_kind not null default 'custom';

-- One "Por escuchar" (listen later) collection per person.
create unique index collections_one_listen_later on public.collections (owner_id) where kind = 'listen_later';

-- Appending to a collection: positions are sortable text ("C" collation).
-- Microsecond timestamps keep appends in order; reordering (phase 4) writes
-- midpoints between neighbours.
create or replace function public.append_position()
returns text
language sql volatile
set search_path = ''
as $$
  select lpad(((extract(epoch from clock_timestamp()) * 1000000)::bigint)::text, 20, '0')
$$;

-- Everything the "Agregar a colección" sheet needs to know about me + album.
create or replace function public.album_state(p_album_id uuid)
returns jsonb
language sql stable
set search_path = ''
as $$
  select jsonb_build_object(
    'rating', (select r.value from public.ratings r where r.user_id = auth.uid() and r.album_id = p_album_id),
    'review', (select jsonb_build_object('id', v.id, 'body', v.body) from public.reviews v
               where v.user_id = auth.uid() and v.album_id = p_album_id order by v.created_at desc limit 1),
    'listens', (select count(*) from public.listens l where l.user_id = auth.uid() and l.album_id = p_album_id),
    'formats', coalesce((select jsonb_agg(distinct s.format) from public.shelf_items s
                         where s.user_id = auth.uid() and s.album_id = p_album_id and s.status = 'owned'), '[]'::jsonb),
    'collections', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', c.id, 'title', c.title, 'kind', c.kind, 'visibility', c.visibility, 'items_count', c.items_count,
               'has_album', exists (select 1 from public.collection_albums ca where ca.collection_id = c.id and ca.album_id = p_album_id))
             order by c.kind desc, c.updated_at desc)
      from public.collections c where c.owner_id = auth.uid()), '[]'::jsonb)
  )
$$;

/*
  save_album: the sheet's single "Guardar / Actualizar".
  null arguments mean "leave as is":
    p_rating            1..10 sets it; p_clear_rating removes it
    p_review            text sets/updates my review; '' deletes it
    p_listen_later      true keeps it in "Por escuchar"; false takes it out
    p_formats           exact set of physical formats I own (vinyl/cd/cassette)
    p_release_id        exact edition (from a barcode scan)
    p_collection_ids    exact set of my custom collections that hold it
    p_new_collection    title of a new collection to create and add it to
    p_log_listen        also write a diary entry for p_listened_on
  An album is never duplicated inside a collection or a format on the shelf:
  saving again updates.
*/
create or replace function public.save_album(
  p_album_id        uuid,
  p_rating          smallint default null,
  p_clear_rating    boolean default false,
  p_review          text default null,
  p_listen_later    boolean default null,
  p_formats         public.media_format[] default null,
  p_release_id      uuid default null,
  p_collection_ids  uuid[] default null,
  p_new_collection  text default null,
  p_log_listen      boolean default false,
  p_listened_on     date default null
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  v_listen uuid;
  v_review uuid;
  v_new uuid;
  v_later uuid;
begin
  if me is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if not exists (select 1 from public.albums where id = p_album_id) then
    raise exception 'album not found' using errcode = 'P0002';
  end if;

  -- rating
  if p_clear_rating then
    delete from public.ratings where user_id = me and album_id = p_album_id;
  elsif p_rating is not null then
    insert into public.ratings (user_id, album_id, value) values (me, p_album_id, p_rating)
    on conflict (user_id, album_id) do update set value = excluded.value;
  end if;

  -- diary entry (optional)
  if p_log_listen then
    insert into public.listens (user_id, album_id, listened_on, is_relisten, rating)
    values (me, p_album_id, coalesce(p_listened_on, current_date),
            exists (select 1 from public.listens where user_id = me and album_id = p_album_id),
            (select value from public.ratings where user_id = me and album_id = p_album_id))
    returning id into v_listen;
  end if;

  -- review: one living review per album, updated in place
  if p_review is not null then
    select id into v_review from public.reviews
     where user_id = me and album_id = p_album_id order by created_at desc limit 1;
    if trim(p_review) = '' then
      if v_review is not null then delete from public.reviews where id = v_review; end if;
    elsif v_review is not null then
      update public.reviews set body = trim(p_review) where id = v_review;
    else
      insert into public.reviews (user_id, album_id, listen_id, body) values (me, p_album_id, v_listen, trim(p_review));
    end if;
  end if;

  -- "Por escuchar"
  if p_listen_later is true then
    select id into v_later from public.collections where owner_id = me and kind = 'listen_later';
    if v_later is null then
      insert into public.collections (owner_id, title, kind, visibility)
      values (me, 'Por escuchar', 'listen_later', 'private') returning id into v_later;
    end if;
    insert into public.collection_albums (collection_id, album_id, position, added_by)
    values (v_later, p_album_id, public.append_position(), me)
    on conflict (collection_id, album_id) do nothing;
  elsif p_listen_later is false then
    delete from public.collection_albums ca using public.collections c
     where ca.collection_id = c.id and c.owner_id = me and c.kind = 'listen_later' and ca.album_id = p_album_id;
  end if;

  -- my collections (custom ones), no duplicates
  if nullif(trim(p_new_collection), '') is not null then
    insert into public.collections (owner_id, title) values (me, left(trim(p_new_collection), 100)) returning id into v_new;
  end if;
  if p_collection_ids is not null then
    delete from public.collection_albums ca using public.collections c
     where ca.collection_id = c.id and c.owner_id = me and c.kind = 'custom'
       and ca.album_id = p_album_id and not (c.id = any (p_collection_ids));
  end if;
  if p_collection_ids is not null or v_new is not null then
    insert into public.collection_albums (collection_id, album_id, position, added_by)
    select c.id, p_album_id, public.append_position(), me
      from public.collections c
     where c.owner_id = me and c.kind = 'custom'
       and (c.id = any (coalesce(p_collection_ids, '{}')) or c.id = v_new)
    on conflict (collection_id, album_id) do nothing;
  end if;

  -- shelf: exactly these formats, one copy each
  if p_formats is not null then
    delete from public.shelf_items
     where user_id = me and album_id = p_album_id and status = 'owned' and not (format = any (p_formats));
    insert into public.shelf_items (user_id, album_id, release_id, format, status, added_via)
    select me, p_album_id,
           (select r.id from public.releases r where r.id = p_release_id and r.format = f),
           f, 'owned', case when p_release_id is not null then 'barcode'::public.added_via else 'search'::public.added_via end
      from unnest(p_formats) as f
     where not exists (select 1 from public.shelf_items s
                        where s.user_id = me and s.album_id = p_album_id and s.status = 'owned' and s.format = f);
    if p_release_id is not null then
      update public.shelf_items s set release_id = p_release_id
        from public.releases r
       where r.id = p_release_id and r.album_id = p_album_id
         and s.user_id = me and s.album_id = p_album_id and s.status = 'owned'
         and s.format = r.format and s.release_id is null;
    end if;
  end if;

  return public.album_state(p_album_id);
end $$;

revoke execute on function public.album_state(uuid) from public, anon;
grant execute on function public.album_state(uuid) to authenticated, service_role;
revoke execute on function public.save_album(uuid, smallint, boolean, text, boolean, public.media_format[], uuid, uuid[], text, boolean, date) from public, anon;
grant execute on function public.save_album(uuid, smallint, boolean, text, boolean, public.media_format[], uuid, uuid[], text, boolean, date) to authenticated, service_role;
grant execute on function public.append_position() to authenticated, service_role;

-- ===== 20261202000200_deezer_ids.sql =====
-- Gatefold · 12 · Deezer ids (fast, popularity-ranked search) + "Escuchar después"

alter table public.albums  add column deezer_id bigint unique;
alter table public.artists add column deezer_id bigint unique;
alter table public.artists add column image_url_xl text;

-- The listen-later collection is now called "Escuchar después".
update public.collections set title = 'Escuchar después' where kind = 'listen_later' and title = 'Por escuchar';

create or replace function public.save_album(
  p_album_id        uuid,
  p_rating          smallint default null,
  p_clear_rating    boolean default false,
  p_review          text default null,
  p_listen_later    boolean default null,
  p_formats         public.media_format[] default null,
  p_release_id      uuid default null,
  p_collection_ids  uuid[] default null,
  p_new_collection  text default null,
  p_log_listen      boolean default false,
  p_listened_on     date default null
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  v_listen uuid;
  v_review uuid;
  v_new uuid;
  v_later uuid;
begin
  if me is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if not exists (select 1 from public.albums where id = p_album_id) then
    raise exception 'album not found' using errcode = 'P0002';
  end if;

  if p_clear_rating then
    delete from public.ratings where user_id = me and album_id = p_album_id;
  elsif p_rating is not null then
    insert into public.ratings (user_id, album_id, value) values (me, p_album_id, p_rating)
    on conflict (user_id, album_id) do update set value = excluded.value;
  end if;

  if p_log_listen then
    insert into public.listens (user_id, album_id, listened_on, is_relisten, rating)
    values (me, p_album_id, coalesce(p_listened_on, current_date),
            exists (select 1 from public.listens where user_id = me and album_id = p_album_id),
            (select value from public.ratings where user_id = me and album_id = p_album_id))
    returning id into v_listen;
  end if;

  if p_review is not null then
    select id into v_review from public.reviews
     where user_id = me and album_id = p_album_id order by created_at desc limit 1;
    if trim(p_review) = '' then
      if v_review is not null then delete from public.reviews where id = v_review; end if;
    elsif v_review is not null then
      update public.reviews set body = trim(p_review) where id = v_review;
    else
      insert into public.reviews (user_id, album_id, listen_id, body) values (me, p_album_id, v_listen, trim(p_review));
    end if;
  end if;

  if p_listen_later is true then
    select id into v_later from public.collections where owner_id = me and kind = 'listen_later';
    if v_later is null then
      insert into public.collections (owner_id, title, kind, visibility)
      values (me, 'Escuchar después', 'listen_later', 'private') returning id into v_later;
    end if;
    insert into public.collection_albums (collection_id, album_id, position, added_by)
    values (v_later, p_album_id, public.append_position(), me)
    on conflict (collection_id, album_id) do nothing;
  elsif p_listen_later is false then
    delete from public.collection_albums ca using public.collections c
     where ca.collection_id = c.id and c.owner_id = me and c.kind = 'listen_later' and ca.album_id = p_album_id;
  end if;

  if nullif(trim(p_new_collection), '') is not null then
    insert into public.collections (owner_id, title) values (me, left(trim(p_new_collection), 100)) returning id into v_new;
  end if;
  if p_collection_ids is not null then
    delete from public.collection_albums ca using public.collections c
     where ca.collection_id = c.id and c.owner_id = me and c.kind = 'custom'
       and ca.album_id = p_album_id and not (c.id = any (p_collection_ids));
  end if;
  if p_collection_ids is not null or v_new is not null then
    insert into public.collection_albums (collection_id, album_id, position, added_by)
    select c.id, p_album_id, public.append_position(), me
      from public.collections c
     where c.owner_id = me and c.kind = 'custom'
       and (c.id = any (coalesce(p_collection_ids, '{}')) or c.id = v_new)
    on conflict (collection_id, album_id) do nothing;
  end if;

  if p_formats is not null then
    delete from public.shelf_items
     where user_id = me and album_id = p_album_id and status = 'owned' and not (format = any (p_formats));
    insert into public.shelf_items (user_id, album_id, release_id, format, status, added_via)
    select me, p_album_id,
           (select r.id from public.releases r where r.id = p_release_id and r.format = f),
           f, 'owned', case when p_release_id is not null then 'barcode'::public.added_via else 'search'::public.added_via end
      from unnest(p_formats) as f
     where not exists (select 1 from public.shelf_items s
                        where s.user_id = me and s.album_id = p_album_id and s.status = 'owned' and s.format = f);
    if p_release_id is not null then
      update public.shelf_items s set release_id = p_release_id
        from public.releases r
       where r.id = p_release_id and r.album_id = p_album_id
         and s.user_id = me and s.album_id = p_album_id and s.status = 'owned'
         and s.format = r.format and s.release_id is null;
    end if;
  end if;

  return public.album_state(p_album_id);
end $$;

-- Create an empty collection from the Estante tab.
create or replace function public.create_collection(p_title text, p_visibility public.visibility default 'public')
returns uuid
language sql
set search_path = ''
as $$
  insert into public.collections (owner_id, title, visibility)
  values (auth.uid(), left(trim(p_title), 100), p_visibility)
  returning id
$$;
revoke execute on function public.create_collection(text, public.visibility) from public, anon;
grant execute on function public.create_collection(text, public.visibility) to authenticated, service_role;

-- ===== 20261202000300_user_taste.sql =====
-- Gatefold · 13 · musical profile from the onboarding questionnaire.
--
-- Primary purpose: personalize the home screen (recommendations).
-- Secondary purpose (marketing / audience profiles for advertisers) only with
-- explicit, revocable consent (marketing_consent) — required by Mexico's
-- LFPDPPP for secondary purposes; disclose it in the Aviso de privacidad.
-- Only the person and the service role (internal analytics) can read it.

create table public.user_taste (
  user_id               uuid primary key references public.profiles on delete cascade default auth.uid(),
  genres                jsonb not null default '[]'::jsonb,   -- [{id, name}] Deezer genre ids
  artists               jsonb not null default '[]'::jsonb,   -- [{deezer_id, name, picture}]
  album_ids             uuid[] not null default '{}',          -- favourite albums (also the Top 4)
  formats               text[] not null default '{}',          -- streaming / vinyl / cd / cassette
  collector             text check (collector in ('no', 'starting', 'yes', 'serious')),
  listen_frequency      text check (listen_frequency in ('daily', 'weekly_several', 'weekly', 'sometimes')),
  discovery             text[] not null default '{}',          -- friends, social, playlists, radio, critics, concerts, stores
  decades               text[] not null default '{}',          -- '1960s' … '2020s'
  concerts              text check (concerts in ('often', 'sometimes', 'rarely')),
  age_range             text check (age_range in ('under_18', '18_24', '25_34', '35_44', '45_54', '55_plus')),
  city                  text check (char_length(city) <= 80),
  marketing_consent     boolean not null default false,
  marketing_consent_at  timestamptz,
  completed_at          timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create trigger user_taste_touch before update on public.user_taste
for each row execute function public.touch_updated_at();

-- Record when consent was given (and clear it when withdrawn).
create or replace function public.user_taste_consent()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.marketing_consent and (tg_op = 'INSERT' or not old.marketing_consent) then
    new.marketing_consent_at := now();
  elsif not new.marketing_consent then
    new.marketing_consent_at := null;
  end if;
  return new;
end $$;

create trigger user_taste_consent before insert or update of marketing_consent on public.user_taste
for each row execute function public.user_taste_consent();

alter table public.user_taste enable row level security;
create policy "user_taste: owner only" on public.user_taste
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select, insert, update, delete on public.user_taste to authenticated;
grant all on public.user_taste to service_role;

-- ===== 20261202000400_rec_feedback.sql =====
-- Gatefold · 14 · feedback on recommendations ("Más como este" / "No me interesa").
-- Private to the person; read by home-feed (service role) to tune their Home.

create table public.rec_feedback (
  user_id           uuid not null references public.profiles on delete cascade default auth.uid(),
  deezer_album_id   bigint not null,
  deezer_artist_id  bigint,
  kind              text not null check (kind in ('more', 'less')),
  created_at        timestamptz not null default now(),
  primary key (user_id, deezer_album_id)
);
create index rec_feedback_user on public.rec_feedback (user_id, created_at desc);

alter table public.rec_feedback enable row level security;
create policy "rec_feedback: owner only" on public.rec_feedback
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select, insert, update, delete on public.rec_feedback to authenticated;
grant all on public.rec_feedback to service_role;

-- ===== 20261203000100_beta_feedback.sql =====
-- Gatefold · 15 · comments from beta testers ("Enviar comentarios").
-- Each person sees only their own; the team reads them with the service role.

create table public.beta_feedback (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid references public.profiles on delete set null default auth.uid(),
  area         text check (area in ('home', 'search', 'album', 'add', 'shelf', 'profile', 'other')),
  message      text not null check (char_length(message) between 1 and 4000),
  app_version  text,
  platform     text,
  created_at   timestamptz not null default now()
);
create index beta_feedback_created on public.beta_feedback (created_at desc);

alter table public.beta_feedback enable row level security;
create policy "beta_feedback: send own" on public.beta_feedback
  for insert with check (user_id = auth.uid());
create policy "beta_feedback: read own" on public.beta_feedback
  for select using (user_id = auth.uid());

grant select, insert on public.beta_feedback to authenticated;
grant all on public.beta_feedback to service_role;

-- ===== 20261203000200_beta_feedback_screen.sql =====
-- Gatefold · 16 · where the beta tester was when they wrote (floating button on
-- every tab) + an inbox view for the team (Supabase dashboard → Table Editor).

alter table public.beta_feedback add column screen text check (char_length(screen) <= 300);

-- Read with the dashboard (postgres) or the service role only.
create view public.beta_feedback_inbox
with (security_invoker = true) as
select f.created_at, p.username, f.area, f.screen, f.message, f.platform, f.app_version, f.id
from public.beta_feedback f
left join public.profiles p on p.id = f.user_id
order by f.created_at desc;

revoke all on public.beta_feedback_inbox from anon, authenticated;
grant select on public.beta_feedback_inbox to service_role;

-- ===== 20261204000100_social_rated.sql =====
-- Gatefold · 17 · phase 5 (social): ratings show up in the following feed.
-- Most people rate from "Agregar" without a diary entry, so a rating gets its
-- own 'rated' activity (one per person + album, refreshed when it changes).

alter type public.activity_verb add value if not exists 'rated';

create or replace function public.activity_from_rating()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    delete from public.activities
     where actor_id = old.user_id and verb = 'rated' and album_id = old.album_id;
  elsif tg_op = 'INSERT' then
    insert into public.activities (actor_id, verb, album_id, subject_id, meta)
    values (new.user_id, 'rated', new.album_id, new.album_id, jsonb_build_object('rating', new.value));
  elsif new.value is distinct from old.value then
    update public.activities
       set meta = meta || jsonb_build_object('rating', new.value), created_at = now()
     where actor_id = new.user_id and verb = 'rated' and album_id = new.album_id;
  end if;
  return null;
end $$;

create trigger ratings_activity after insert or update of value or delete on public.ratings
for each row execute function public.activity_from_rating();

-- Comments are part of the conversation around a review: also tell the people
-- who already commented (not only the author).
create or replace function public.notify_review_thread()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  author uuid;
  other uuid;
begin
  select user_id into author from public.reviews where id = new.review_id;
  for other in
    select distinct c.user_id from public.review_comments c
     where c.review_id = new.review_id and c.user_id <> new.user_id and c.user_id <> author and c.id <> new.id
  loop
    perform public.notify(other, new.user_id, 'review_comment', new.review_id);
  end loop;
  return null;
end $$;

create trigger review_comments_thread after insert on public.review_comments
for each row execute function public.notify_review_thread();

-- Deleting a comment removes its notification to the author.
create or replace function public.unnotify_comment()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  delete from public.notifications n
   where n.actor_id = old.user_id and n.type = 'review_comment' and n.subject_id = old.review_id
     and not exists (select 1 from public.review_comments c
                      where c.review_id = old.review_id and c.user_id = old.user_id and c.id <> old.id);
  return null;
end $$;

create trigger review_comments_unnotify after delete on public.review_comments
for each row execute function public.unnotify_comment();

-- ===== 20261204000200_social_rated_backfill.sql =====
-- Gatefold · 18 · existing ratings get their 'rated' activity (separate file:
-- a new enum value can only be used once the previous migration committed).
insert into public.activities (actor_id, verb, album_id, subject_id, meta, created_at)
select r.user_id, 'rated', r.album_id, r.album_id, jsonb_build_object('rating', r.value), r.updated_at
  from public.ratings r
 where not exists (select 1 from public.activities a
                    where a.actor_id = r.user_id and a.verb = 'rated' and a.album_id = r.album_id);

-- ===== 20261204000300_blocks_reports_ui.sql =====
-- Gatefold · 19 · block & report from the app.
-- Blocked people are hidden by RLS, so "Cuentas bloqueadas" (to unblock) needs
-- a definer function that returns only *my* blocks.

create or replace function public.my_blocked_profiles()
returns table (id uuid, username text, display_name text, avatar_url text, blocked_at timestamptz)
language sql stable security definer
set search_path = ''
as $$
  select p.id, p.username, p.display_name, p.avatar_url, b.created_at
    from public.blocks b
    join public.profiles p on p.id = b.blocked_id
   where b.blocker_id = auth.uid()
   order by b.created_at desc
$$;
revoke execute on function public.my_blocked_profiles() from public, anon;
grant execute on function public.my_blocked_profiles() to authenticated;

-- One open report per person and thing (tapping twice does not duplicate).
create unique index reports_one_open on public.reports (reporter_id, target_type, target_id) where status = 'open';

-- Team inbox (Supabase dashboard → Table Editor), newest first.
create view public.reports_inbox
with (security_invoker = true) as
select r.created_at, r.status, r.target_type, r.reason,
       rp.username as reporter,
       case r.target_type
         when 'profile' then (select '@' || p.username from public.profiles p where p.id = r.target_id)
         when 'review' then (select '@' || p.username || ': ' || left(v.body, 140) from public.reviews v join public.profiles p on p.id = v.user_id where v.id = r.target_id)
         when 'comment' then (select '@' || p.username || ': ' || left(c.body, 140) from public.review_comments c join public.profiles p on p.id = c.user_id where c.id = r.target_id)
         when 'collection' then (select '@' || p.username || ': ' || c.title from public.collections c join public.profiles p on p.id = c.owner_id where c.id = r.target_id)
       end as target,
       r.target_id, r.id
from public.reports r
left join public.profiles rp on rp.id = r.reporter_id
order by r.created_at desc;

revoke all on public.reports_inbox from anon, authenticated;
grant select on public.reports_inbox to service_role;

-- ===== 20261205000100_shares.sql =====
-- Gatefold · 20 · "Enviar a un amigo": send a record, collection or review to
-- someone you follow, with an optional message. Arrives as a notification.

alter type public.notification_type add value if not exists 'share';

create table public.shares (
  id            uuid primary key default gen_random_uuid(),
  sender_id     uuid not null references public.profiles on delete cascade default auth.uid(),
  recipient_id  uuid not null references public.profiles on delete cascade,
  kind          text not null check (kind in ('album', 'collection', 'review')),
  subject_id    uuid not null,
  message       text check (char_length(message) <= 500),
  created_at    timestamptz not null default now(),
  check (sender_id <> recipient_id)
);
create index shares_recipient on public.shares (recipient_id, created_at desc);
create index shares_sender on public.shares (sender_id, created_at desc);

alter table public.shares enable row level security;
create policy "shares: parties see" on public.shares
  for select using (sender_id = auth.uid() or recipient_id = auth.uid());
-- Only to people you follow, never across a block.
create policy "shares: send to people you follow" on public.shares
  for insert with check (
    sender_id = auth.uid()
    and exists (select 1 from public.follows f where f.follower_id = auth.uid() and f.followee_id = recipient_id)
    and not public.is_blocked_between(auth.uid(), recipient_id)
  );
create policy "shares: parties delete" on public.shares
  for delete using (sender_id = auth.uid() or recipient_id = auth.uid());
grant select, insert, delete on public.shares to authenticated;
grant all on public.shares to service_role;

-- Anti-spam: at most 60 sends per hour per person.
create or replace function public.shares_guard()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.shares
       where sender_id = new.sender_id and created_at > now() - interval '1 hour') >= 60 then
    raise exception 'too many shares' using errcode = '54000';
  end if;
  return new;
end $$;

create trigger shares_guard before insert on public.shares
for each row execute function public.shares_guard();

create or replace function public.shares_notify()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  perform public.notify(new.recipient_id, new.sender_id, 'share', new.id);
  return null;
end $$;

create trigger shares_notify after insert on public.shares
for each row execute function public.shares_notify();

-- ===== 20261205000200_shares_shelf.sql =====
-- Gatefold · 21 · "Enviar a un amigo" también para la colección física:
-- kind 'shelf', subject_id = the owner's profile id.
alter table public.shares drop constraint if exists shares_kind_check;
alter table public.shares add constraint shares_kind_check
  check (kind in ('album', 'collection', 'review', 'shelf'));

-- ===== 20261207000100_team_notify.sql =====
-- Gatefold · 22 · Email the team inbox on new beta feedback and reports.
-- A trigger posts the row to the team-notify edge function through pg_net,
-- signed with a shared secret kept in Vault ('team_notify_secret').
-- Without pg_net or the secret (local tests) the trigger does nothing.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net;
  end if;
end $$;

create or replace function public.notify_team()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  secret text;
begin
  if to_regnamespace('net') is null or to_regnamespace('vault') is null then
    return new;
  end if;
  execute 'select decrypted_secret from vault.decrypted_secrets where name = $1 limit 1'
    into secret using 'team_notify_secret';
  if secret is null then
    return new;
  end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3)'
    using 'https://hxxtsanertauqktoumre.supabase.co/functions/v1/team-notify',
          jsonb_build_object('table', tg_table_name, 'record', to_jsonb(new)),
          jsonb_build_object('Content-Type', 'application/json', 'x-notify-secret', secret);
  return new;
exception when others then
  -- Never block a comment or a report because the email failed.
  raise warning 'notify_team: %', sqlerrm;
  return new;
end;
$$;

revoke all on function public.notify_team() from public, anon, authenticated;

drop trigger if exists beta_feedback_notify on public.beta_feedback;
create trigger beta_feedback_notify after insert on public.beta_feedback
for each row execute function public.notify_team();

drop trigger if exists reports_notify on public.reports;
create trigger reports_notify after insert on public.reports
for each row execute function public.notify_team();

-- ===== 20261207000200_mentions.sql =====
-- Gatefold · 23 · @menciones en reseñas y comentarios → notificación 'mention'.
-- (Apply the ALTER TYPE on its own first: an enum value can't be used in the
-- same transaction that adds it.)
alter type public.notification_type add value if not exists 'mention';

-- Usernames mentioned in a text (lowercase, at most 10).
create or replace function public.mentioned_usernames(body text)
returns text[]
language sql immutable
set search_path = ''
as $$
  select coalesce(array_agg(distinct u) filter (where u is not null), '{}')
    from (select lower(m[1]) as u
            from regexp_matches(coalesce(body, ''), '(?:^|[^a-zA-Z0-9_.@])@([a-zA-Z0-9_.]{3,20})', 'g') as m
           limit 10) s
$$;

-- Notify each mentioned person who can see the author's content.
create or replace function public.notify_mentions(actor uuid, review uuid, body text, skip text[] default '{}')
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  target uuid;
begin
  for target in
    select p.id
      from public.profiles p
      join public.profiles a on a.id = actor
     where p.username::text = any(public.mentioned_usernames(body))
       and not (p.username::text = any(skip))
       and (not a.is_private
            or exists (select 1 from public.follows f where f.follower_id = p.id and f.followee_id = actor))
  loop
    -- A mention says more than "commented": replace that notification.
    delete from public.notifications n
     where n.recipient_id = target and n.actor_id = actor and n.subject_id = review
       and n.type = 'review_comment' and n.read_at is null;
    perform public.notify(target, actor, 'mention', review);
  end loop;
end $$;
revoke execute on function public.notify_mentions(uuid, uuid, text, text[]) from public, anon, authenticated;

create or replace function public.review_comment_mentions()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  perform public.notify_mentions(new.user_id, new.review_id, new.body);
  return null;
end $$;

-- Named to run after the other comment triggers (they fire alphabetically).
create trigger review_comments_zmentions after insert on public.review_comments
for each row execute function public.review_comment_mentions();

create or replace function public.review_mentions()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    -- Only people newly mentioned by the edit.
    perform public.notify_mentions(new.user_id, new.id, new.body, public.mentioned_usernames(old.body));
  else
    perform public.notify_mentions(new.user_id, new.id, new.body);
  end if;
  return null;
end $$;

create trigger reviews_mentions after insert or update of body on public.reviews
for each row execute function public.review_mentions();

-- ===== 20261207000300_posts.sql =====
-- Gatefold · Noticias: articles, ranked lists (e.g. "Top 50 de 2026"), events
-- and news written by the team (profiles.role = 'staff' or 'curator').
-- Everyone reads what is published; only the team writes. Drafts
-- (published_at null or in the future) are visible to the team only.

create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role in ('staff', 'curator')
  );
$$;

-- anon needs it too: the read policy below calls it (it is simply false there).
revoke execute on function public.is_staff() from public;
grant execute on function public.is_staff() to anon, authenticated;

create table if not exists public.posts (
  id               uuid primary key default gen_random_uuid(),
  kind             text not null default 'article' check (kind in ('article', 'list', 'event', 'news')),
  title            text not null check (char_length(btrim(title)) between 1 and 140),
  dek              text check (dek is null or char_length(dek) <= 280),
  body             text not null default '' check (char_length(body) <= 20000),
  cover_url        text check (cover_url is null or cover_url ~ '^https://'),
  -- Ordered albums: the ranking of a list, or the records an article talks about.
  album_ids        uuid[] not null default '{}' check (cardinality(album_ids) <= 100),
  event_starts_at  timestamptz,
  event_place      text check (event_place is null or char_length(event_place) <= 140),
  event_url        text check (event_url is null or event_url ~ '^https://'),
  author_id        uuid references public.profiles (id) on delete set null default auth.uid(),
  published_at     timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create index if not exists posts_published_idx on public.posts (published_at desc) where published_at is not null;
create index if not exists posts_author_idx on public.posts (author_id);

drop trigger if exists posts_touch on public.posts;
create trigger posts_touch before update on public.posts
for each row execute function public.touch_updated_at();

alter table public.posts enable row level security;

drop policy if exists "posts: published or team" on public.posts;
create policy "posts: published or team" on public.posts
  for select to anon, authenticated
  using (published_at <= now() or (select public.is_staff()));

drop policy if exists "posts: team inserts" on public.posts;
create policy "posts: team inserts" on public.posts
  for insert to authenticated
  with check ((select public.is_staff()));

drop policy if exists "posts: team updates" on public.posts;
create policy "posts: team updates" on public.posts
  for update to authenticated
  using ((select public.is_staff()))
  with check ((select public.is_staff()));

drop policy if exists "posts: team deletes" on public.posts;
create policy "posts: team deletes" on public.posts
  for delete to authenticated
  using ((select public.is_staff()));

grant select on public.posts to anon, authenticated;
grant insert, update, delete on public.posts to authenticated;
grant all on public.posts to service_role;

-- ===== 20261207000400_post_social.sql =====
-- Gatefold · Noticias: likes and comments on posts, and uploaded cover images.

alter table public.posts
  add column if not exists likes_count    integer not null default 0,
  add column if not exists comments_count integer not null default 0;

-- Readers can't touch the counters (only the triggers below do).
revoke update on public.posts from authenticated;
grant update (kind, title, dek, body, cover_url, album_ids, event_starts_at, event_place, event_url, published_at)
  on public.posts to authenticated;

create table if not exists public.post_likes (
  post_id    uuid not null references public.posts on delete cascade,
  user_id    uuid not null references public.profiles on delete cascade default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index if not exists post_likes_user on public.post_likes (user_id);

create table if not exists public.post_comments (
  id         uuid primary key default gen_random_uuid(),
  post_id    uuid not null references public.posts on delete cascade,
  user_id    uuid not null references public.profiles on delete cascade default auth.uid(),
  body       text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists post_comments_post on public.post_comments (post_id, created_at);
create index if not exists post_comments_user on public.post_comments (user_id);

create or replace function public.post_counters()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  delta integer := case when tg_op = 'INSERT' then 1 else -1 end;
  target uuid := coalesce(new.post_id, old.post_id);
begin
  if tg_table_name = 'post_likes' then
    update public.posts set likes_count = greatest(likes_count + delta, 0) where id = target;
  else
    update public.posts set comments_count = greatest(comments_count + delta, 0) where id = target;
  end if;
  return null;
end;
$$;

drop trigger if exists post_likes_count on public.post_likes;
create trigger post_likes_count after insert or delete on public.post_likes
for each row execute function public.post_counters();
drop trigger if exists post_comments_count on public.post_comments;
create trigger post_comments_count after insert or delete on public.post_comments
for each row execute function public.post_counters();

alter table public.post_likes enable row level security;
alter table public.post_comments enable row level security;

-- A post is "visible" when the posts policy lets you read it (published, or you're the team).
drop policy if exists "post_likes: visible" on public.post_likes;
create policy "post_likes: visible" on public.post_likes
  for select to anon, authenticated
  using (exists (select 1 from public.posts p where p.id = post_id));
drop policy if exists "post_likes: like what you can see" on public.post_likes;
create policy "post_likes: like what you can see" on public.post_likes
  for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.posts p where p.id = post_id));
drop policy if exists "post_likes: unlike" on public.post_likes;
create policy "post_likes: unlike" on public.post_likes
  for delete to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "post_comments: visible" on public.post_comments;
create policy "post_comments: visible" on public.post_comments
  for select to anon, authenticated
  using (
    exists (select 1 from public.posts p where p.id = post_id)
    and not public.is_blocked_between((select auth.uid()), user_id)
  );
drop policy if exists "post_comments: comment what you can see" on public.post_comments;
create policy "post_comments: comment what you can see" on public.post_comments
  for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.posts p where p.id = post_id));
-- Authors delete their own comments; the team moderates any.
drop policy if exists "post_comments: delete" on public.post_comments;
create policy "post_comments: delete" on public.post_comments
  for delete to authenticated
  using (user_id = (select auth.uid()) or (select public.is_staff()));

grant select on public.post_likes, public.post_comments to anon, authenticated;
grant insert, delete on public.post_likes, public.post_comments to authenticated;
grant all on public.post_likes, public.post_comments to service_role;

-- Uploaded covers: public read, only the team writes (folder = uploader's id).
do $$
begin
  if not exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    raise notice 'storage schema not present, skipping post-covers bucket';
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('post-covers', 'post-covers', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
  on conflict (id) do nothing;

  execute 'drop policy if exists "post-covers: public read" on storage.objects';
  execute $p$
    create policy "post-covers: public read" on storage.objects
      for select using (bucket_id = 'post-covers')
  $p$;
  execute 'drop policy if exists "post-covers: team uploads" on storage.objects';
  execute $p$
    create policy "post-covers: team uploads" on storage.objects
      for insert to authenticated
      with check (bucket_id = 'post-covers' and (select public.is_staff())
                  and (storage.foldername(name))[1] = (select auth.uid())::text)
  $p$;
  execute 'drop policy if exists "post-covers: team deletes" on storage.objects';
  execute $p$
    create policy "post-covers: team deletes" on storage.objects
      for delete to authenticated
      using (bucket_id = 'post-covers' and (select public.is_staff()))
  $p$;
end $$;

-- ===== 20261207000500_app_errors.sql =====
-- Gatefold · automatic error reports (a free, in-house alternative to Sentry).
-- The app calls log_app_error() when something breaks. The same error is
-- grouped by a fingerprint and counted; the team gets ONE email the first
-- time each error appears (through notify_team → team-notify).

create table if not exists public.app_errors (
  fingerprint   text primary key,
  message       text not null,
  stack         text,
  screen        text,
  platform      text,
  app_version   text,
  last_user_id  uuid references public.profiles (id) on delete set null,
  occurrences   integer not null default 1,
  first_seen    timestamptz not null default now(),
  last_seen     timestamptz not null default now()
);
create index if not exists app_errors_last_seen on public.app_errors (last_seen desc);
create index if not exists app_errors_last_user on public.app_errors (last_user_id);

alter table public.app_errors enable row level security;
-- Only the team reads them in the app; writes go through the function below.
drop policy if exists "app_errors: team reads" on public.app_errors;
create policy "app_errors: team reads" on public.app_errors
  for select to authenticated using ((select public.is_staff()));
grant select on public.app_errors to authenticated;
grant all on public.app_errors to service_role;

create or replace function public.log_app_error(
  p_message text,
  p_stack text default null,
  p_screen text default null,
  p_platform text default null,
  p_app_version text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  msg text := left(coalesce(nullif(btrim(p_message), ''), 'Error sin mensaje'), 500);
  -- Same message + same top frame = same error (line numbers in bundles change per release, that's fine).
  fp text := md5(msg || '|' || coalesce(split_part(coalesce(p_stack, ''), E'\n', 2), ''));
begin
  if (select auth.uid()) is null then
    return;
  end if;
  update public.app_errors
     set occurrences = occurrences + 1, last_seen = now(), last_user_id = (select auth.uid()),
         screen = coalesce(left(p_screen, 200), screen)
   where fingerprint = fp;
  if found then
    return;
  end if;
  -- Flood guard: at most 30 new distinct errors per hour (so at most 30 emails).
  if (select count(*) from public.app_errors where first_seen > now() - interval '1 hour') >= 30 then
    return;
  end if;
  insert into public.app_errors (fingerprint, message, stack, screen, platform, app_version, last_user_id)
  values (fp, msg, left(p_stack, 4000), left(p_screen, 200), left(p_platform, 100), left(p_app_version, 50), (select auth.uid()))
  on conflict (fingerprint) do update set occurrences = public.app_errors.occurrences + 1, last_seen = now();
end;
$$;

revoke all on function public.log_app_error(text, text, text, text, text) from public, anon;
grant execute on function public.log_app_error(text, text, text, text, text) to authenticated;

drop trigger if exists app_errors_notify on public.app_errors;
create trigger app_errors_notify after insert on public.app_errors
for each row execute function public.notify_team();

-- ===== 20261207000600_lock_trigger_functions.sql =====
-- Gatefold · security advisor: trigger functions (counters, notifications,
-- activity) must not be callable through the API (/rest/v1/rpc/...). Triggers
-- keep firing: PostgreSQL does not check EXECUTE when it runs a trigger.
-- Helpers used inside RLS policies (can_see_user, is_staff, …) stay callable.
do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prorettype = 'trigger'::regtype
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
  end loop;
end $$;

-- New trigger functions in later migrations need the same revoke.

-- ===== 20261208000100_hardening.sql =====
-- Gatefold · security hardening (8 dic 2026).
--
-- 1. Abuse limits for the public catalog functions (rate_limits + hit_rate_limit),
--    and old cache rows cleaned up, so nobody can fill the free database.
-- 2. Blocks stay private: through the API you can only ask whether YOU are in a
--    block; internal code uses blocked_pair().
-- 3. Storage buckets can't be listed by anyone (files stay public by URL).
-- 4. Size limits on the last free-form columns people can write.

-- 1 · Rate limits ----------------------------------------------------------------

create table public.rate_limits (
  bucket        text not null,
  key           text not null,            -- hashed client IP, or 'all' for global caps
  window_start  timestamptz not null,
  hits          integer not null default 0,
  primary key (bucket, key, window_start)
);
alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from public, anon, authenticated;

-- Counts one hit and says whether the caller is still within `p_max` per window.
-- Now and then it also clears old counters and stale cache rows.
create or replace function public.hit_rate_limit(p_bucket text, p_key text, p_max integer, p_window_seconds integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  w timestamptz := to_timestamp(floor(extract(epoch from now()) / greatest(p_window_seconds, 1)) * greatest(p_window_seconds, 1));
  n integer;
begin
  insert into public.rate_limits as r (bucket, key, window_start, hits)
  values (left(p_bucket, 40), left(p_key, 80), w, 1)
  on conflict (bucket, key, window_start) do update set hits = r.hits + 1
  returning hits into n;

  if random() < 0.02 then
    delete from public.rate_limits where window_start < now() - interval '2 days';
    delete from public.catalog_search_cache
     where fetched_at < now() - interval '8 days'
        or (q like 'home:%' and fetched_at < now() - interval '1 day');
  end if;
  return n <= p_max;
end $$;
revoke execute on function public.hit_rate_limit(text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.hit_rate_limit(text, text, integer, integer) to service_role;

-- 2 · Blocks are private ---------------------------------------------------------

create or replace function public.blocked_pair(a uuid, b uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select a is not null and b is not null and exists (
    select 1 from public.blocks
    where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a)
  )
$$;
revoke execute on function public.blocked_pair(uuid, uuid) from public, anon, authenticated;

-- Used by RLS policies, always with the viewer as one side. Asked about two
-- other people it answers false, so nobody can map who blocked whom.
create or replace function public.is_blocked_between(a uuid, b uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select (select auth.uid()) in (a, b) and public.blocked_pair(a, b)
$$;

create or replace function public.notify(recipient uuid, actor uuid, kind public.notification_type, subject uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if recipient is null or recipient = actor or public.blocked_pair(recipient, actor) then
    return;
  end if;
  insert into public.notifications (recipient_id, actor_id, type, subject_id)
  values (recipient, actor, kind, subject);
end $$;
revoke execute on function public.notify(uuid, uuid, public.notification_type, uuid) from public, anon, authenticated;

-- 3 · Storage: no listing --------------------------------------------------------
-- Public buckets serve files by URL without these policies; a SELECT policy for
-- everyone only adds the ability to list every file. Owners keep SELECT on
-- their own folder (uploads that replace a file need it).

do $do$
begin
  if to_regnamespace('storage') is null then return; end if;  -- local test database
  drop policy if exists "avatars: public read" on storage.objects;
  create policy "avatars: owner reads" on storage.objects
    for select to authenticated
    using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
  drop policy if exists "post-covers: public read" on storage.objects;
  create policy "post-covers: team reads" on storage.objects
    for select to authenticated
    using (bucket_id = 'post-covers' and (select public.is_staff()));
end $do$;

-- 4 · Size limits ------------------------------------------------------------------

alter table public.profiles
  add constraint profiles_avatar_url_check check (avatar_url is null or (avatar_url ~ '^https://' and char_length(avatar_url) <= 1000)),
  add constraint profiles_locale_check check (locale is null or char_length(locale) <= 20);
alter table public.collection_albums
  add constraint collection_albums_position_check check (char_length(position) <= 64);
alter table public.push_tokens
  add constraint push_tokens_token_check check (char_length(token) <= 512);
alter table public.user_taste
  add constraint user_taste_size_check check (
    pg_column_size(genres) <= 20000 and pg_column_size(artists) <= 50000
    and coalesce(cardinality(album_ids), 0) <= 50 and coalesce(cardinality(formats), 0) <= 10
    and coalesce(cardinality(discovery), 0) <= 20 and coalesce(cardinality(decades), 0) <= 20
  );

-- 5 · Anti-spam: per-person caps per hour --------------------------------------------
-- Feedback and reports email the team (Resend's free plan has a daily cap);
-- comments notify people. One account can't flood any of them.

create or replace function public.limit_inserts_per_hour()
returns trigger
language plpgsql
security definer
set search_path = ''
as $f$
declare
  who_col text := tg_argv[0];
  max_per_hour integer := tg_argv[1]::integer;
  who uuid := (to_jsonb(new) ->> who_col)::uuid;
  n integer;
begin
  execute format('select count(*) from %I.%I where %I = $1 and created_at > now() - interval ''1 hour''', tg_table_schema, tg_table_name, who_col)
    into n using who;
  if n >= max_per_hour then
    raise exception 'too many, try again later' using errcode = '54000';
  end if;
  return new;
end $f$;
revoke execute on function public.limit_inserts_per_hour() from public, anon, authenticated;

create trigger beta_feedback_limit before insert on public.beta_feedback
  for each row execute function public.limit_inserts_per_hour('user_id', '10');
create trigger reports_limit before insert on public.reports
  for each row execute function public.limit_inserts_per_hour('reporter_id', '20');
create trigger review_comments_limit before insert on public.review_comments
  for each row execute function public.limit_inserts_per_hour('user_id', '60');
create trigger post_comments_limit before insert on public.post_comments
  for each row execute function public.limit_inserts_per_hour('user_id', '60');

-- Links in news posts open in the browser: only https.
alter table public.posts
  add constraint posts_urls_https check (
    (event_url is null or event_url ~ '^https://') and (cover_url is null or cover_url ~ '^https://')
  );

-- ===== 20261208000200_analytics.sql =====
-- Gatefold · usage analytics, in-house (no third parties).
--
-- The app records sessions, screen views and a few key actions of signed-in
-- people. Only the team can read them, through analytics_summary(). Rows
-- older than 13 months are deleted. Disclosed in the Aviso de privacidad.

create table public.app_events (
  id          bigint generated always as identity primary key,
  user_id     uuid not null default auth.uid() references public.profiles on delete cascade,
  session_id  uuid not null,
  name        text not null check (name ~ '^[a-z_]{2,40}$'),
  screen      text check (char_length(screen) <= 120),
  props       jsonb not null default '{}'::jsonb check (pg_column_size(props) <= 2000),
  platform    text check (platform in ('web', 'ios', 'android')),
  created_at  timestamptz not null default now()
);
create index app_events_created on public.app_events (created_at);
create index app_events_user on public.app_events (user_id, created_at);

alter table public.app_events enable row level security;
create policy "app_events: send own" on public.app_events
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "app_events: team reads" on public.app_events
  for select to authenticated using ((select public.is_staff()));
grant insert, select on public.app_events to authenticated;

-- Nobody floods it: at most 1000 events per person per hour.
create trigger app_events_limit before insert on public.app_events
  for each row execute function public.limit_inserts_per_hour('user_id', '1000');

-- Everything the team's stats screen shows, in one call.
create or replace function public.analytics_summary(p_days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  days integer := least(greatest(coalesce(p_days, 30), 7), 180);
  since timestamptz := date_trunc('day', now()) - make_interval(days => days - 1);
  result jsonb;
begin
  if not (select public.is_staff()) then
    raise exception 'team only' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'generated_at', now(),
    'users_total', (select count(*) from public.profiles where onboarded_at is not null),
    'users_new_7d', (select count(*) from public.profiles where onboarded_at > now() - interval '7 days'),
    'active_1d', (select count(distinct user_id) from public.app_events where created_at > now() - interval '1 day'),
    'active_7d', (select count(distinct user_id) from public.app_events where created_at > now() - interval '7 days'),
    'active_30d', (select count(distinct user_id) from public.app_events where created_at > now() - interval '30 days'),
    -- Of people who joined 7-60 days ago: how many came back on day 7 or later.
    'retention_d7', (
      select case when count(*) = 0 then null else round(100.0 * count(*) filter (where back) / count(*)) end
      from (
        select p.id, exists (
          select 1 from public.app_events e
          where e.user_id = p.id and e.created_at >= p.onboarded_at + interval '7 days'
        ) as back
        from public.profiles p
        where p.onboarded_at between now() - interval '60 days' and now() - interval '7 days'
      ) x
    ),
    -- Of people who joined in the last 30 days: how many rated or saved a record.
    'activation', (
      select case when count(*) = 0 then null else round(100.0 * count(*) filter (where active) / count(*)) end
      from (
        select p.id, (exists (select 1 from public.ratings r where r.user_id = p.id)
                      or exists (select 1 from public.collection_albums ca where ca.added_by = p.id)) as active
        from public.profiles p
        where p.onboarded_at > now() - interval '30 days'
      ) x
    ),
    'avg_session_min', (
      select round((avg(extract(epoch from (last_at - first_at))) / 60)::numeric, 1)
      from (
        select min(created_at) first_at, max(created_at) last_at
        from public.app_events where created_at > now() - interval '7 days'
        group by session_id having count(*) > 1
      ) s
    ),
    'daily', (
      select coalesce(jsonb_agg(jsonb_build_object('day', d::date, 'users', coalesce(u.users, 0), 'sessions', coalesce(u.sessions, 0)) order by d), '[]'::jsonb)
      from generate_series(since, date_trunc('day', now()), interval '1 day') d
      left join (
        select date_trunc('day', created_at) as d0, count(distinct user_id) users, count(distinct session_id) sessions
        from public.app_events where created_at >= since group by 1
      ) u on u.d0 = d
    ),
    'screens', (
      select coalesce(jsonb_agg(jsonb_build_object('screen', screen, 'views', views, 'users', users) order by views desc), '[]'::jsonb)
      from (
        select screen, count(*) views, count(distinct user_id) users
        from public.app_events
        where name = 'screen_view' and created_at > now() - interval '7 days' and screen is not null
        group by screen order by views desc limit 15
      ) s
    ),
    'events', (
      select coalesce(jsonb_agg(jsonb_build_object('name', name, 'count', n, 'users', users) order by n desc), '[]'::jsonb)
      from (
        select name, count(*) n, count(distinct user_id) users
        from public.app_events
        where name not in ('screen_view', 'session_start') and created_at > now() - interval '7 days'
        group by name order by n desc limit 20
      ) s
    )
  ) into result;

  return result;
end $$;
revoke execute on function public.analytics_summary(integer) from public, anon;
grant execute on function public.analytics_summary(integer) to authenticated;

-- Old events are cleared together with the other housekeeping.
create or replace function public.hit_rate_limit(p_bucket text, p_key text, p_max integer, p_window_seconds integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  w timestamptz := to_timestamp(floor(extract(epoch from now()) / greatest(p_window_seconds, 1)) * greatest(p_window_seconds, 1));
  n integer;
begin
  insert into public.rate_limits as r (bucket, key, window_start, hits)
  values (left(p_bucket, 40), left(p_key, 80), w, 1)
  on conflict (bucket, key, window_start) do update set hits = r.hits + 1
  returning hits into n;

  if random() < 0.02 then
    delete from public.rate_limits where window_start < now() - interval '2 days';
    delete from public.catalog_search_cache
     where fetched_at < now() - interval '8 days'
        or (q like 'home:%' and fetched_at < now() - interval '1 day');
    delete from public.app_events where created_at < now() - interval '13 months';
  end if;
  return n <= p_max;
end $$;
revoke execute on function public.hit_rate_limit(text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.hit_rate_limit(text, text, integer, integer) to service_role;

-- ===== 20261208000300_inbox.sql =====
-- Gatefold · Mensajes: the records, collections and reviews people send you
-- become conversations, and you can answer with text.
--
-- shares gains kind 'text' (no subject) and read_at. You can write to people
-- you follow, and answer anyone who already wrote to you. Never across a block.

alter table public.shares alter column subject_id drop not null;
alter table public.shares drop constraint if exists shares_kind_check;
alter table public.shares add constraint shares_kind_check
  check (kind in ('album', 'collection', 'review', 'shelf', 'text'));
alter table public.shares add constraint shares_subject_check
  check ((kind = 'text') = (subject_id is null));
alter table public.shares add constraint shares_text_check
  check (kind <> 'text' or char_length(btrim(message)) between 1 and 500);
alter table public.shares add column read_at timestamptz;
create index shares_unread on public.shares (recipient_id) where read_at is null;

drop policy if exists "shares: send to people you follow" on public.shares;
create policy "shares: send to people you follow or who wrote to you" on public.shares
  for insert with check (
    sender_id = (select auth.uid())
    and not public.is_blocked_between((select auth.uid()), recipient_id)
    and (
      exists (select 1 from public.follows f where f.follower_id = (select auth.uid()) and f.followee_id = recipient_id)
      or exists (select 1 from public.shares s where s.sender_id = shares.recipient_id and s.recipient_id = (select auth.uid()))
    )
  );

-- A chat needs a bit more room than "send a record": 200 per hour.
create or replace function public.shares_guard()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.shares
       where sender_id = new.sender_id and created_at > now() - interval '1 hour') >= 200 then
    raise exception 'too many shares' using errcode = '54000';
  end if;
  return new;
end $$;
revoke execute on function public.shares_guard() from public, anon, authenticated;

-- Text replies show up in Mensajes (with its badge), not in Notificaciones.
create or replace function public.shares_notify()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.kind <> 'text' then
    perform public.notify(new.recipient_id, new.sender_id, 'share', new.id);
  end if;
  return null;
end $$;
revoke execute on function public.shares_notify() from public, anon, authenticated;

-- One row per conversation: the other person, the last item and how many are unread.
create or replace function public.inbox_threads()
returns table (other_id uuid, last_id uuid, last_kind text, last_message text, last_from_me boolean, last_at timestamptz, unread integer)
language sql
stable
set search_path = ''
as $$
  with mine as (
    select s.*, case when s.sender_id = (select auth.uid()) then s.recipient_id else s.sender_id end as other
    from public.shares s
    where s.sender_id = (select auth.uid()) or s.recipient_id = (select auth.uid())
  )
  select distinct on (m.other)
    m.other, m.id, m.kind, m.message, m.sender_id = (select auth.uid()), m.created_at,
    (select count(*)::int from mine u where u.other = m.other and u.recipient_id = (select auth.uid()) and u.read_at is null)
  from mine m
  where not public.is_blocked_between((select auth.uid()), m.other)
  order by m.other, m.created_at desc
$$;
revoke execute on function public.inbox_threads() from public, anon;
grant execute on function public.inbox_threads() to authenticated;

-- Opening a conversation marks what they sent you as read.
create or replace function public.mark_thread_read(p_other uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.shares set read_at = now()
  where recipient_id = (select auth.uid()) and sender_id = p_other and read_at is null
$$;
revoke execute on function public.mark_thread_read(uuid) from public, anon;
grant execute on function public.mark_thread_read(uuid) to authenticated;

create or replace function public.inbox_unread()
returns integer
language sql
stable
set search_path = ''
as $$
  select count(*)::int from public.shares s
  where s.recipient_id = (select auth.uid()) and s.read_at is null
    and not public.is_blocked_between((select auth.uid()), s.sender_id)
$$;
revoke execute on function public.inbox_unread() from public, anon;
grant execute on function public.inbox_unread() to authenticated;

-- ===== 20261208000400_follow_notifications.sql =====
-- Gatefold · Notificaciones de lo que sigues:
--   post          the team published a news post / list / event (everyone)
--   post_mention  someone @mentioned you in a comment on a news post
--   friend_review someone you follow wrote a review
--   new_release   an artist among your favourites released an album or EP
-- (Apply the ALTER TYPEs on their own first: an enum value can't be used in
-- the same transaction that adds it.)
alter type public.notification_type add value if not exists 'post';
alter type public.notification_type add value if not exists 'post_mention';
alter type public.notification_type add value if not exists 'friend_review';
alter type public.notification_type add value if not exists 'new_release';

-- New releases have no person behind them.
alter table public.notifications alter column actor_id drop not null;

-- 1 · Team posts ------------------------------------------------------------------
-- Everyone hears about a post once, when it goes live. Scheduled posts
-- (published_at in the future) are picked up by notify_due_posts() every hour.
alter table public.posts add column if not exists notified_at timestamptz;

create or replace function public.notify_post(p public.posts)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  insert into public.notifications (recipient_id, actor_id, type, subject_id)
  select pr.id, p.author_id, 'post', p.id
    from public.profiles pr
   where pr.onboarded_at is not null
     and pr.id is distinct from p.author_id
     and (p.author_id is null or not public.blocked_pair(pr.id, p.author_id));
  update public.posts set notified_at = now() where id = p.id;
end $$;
revoke execute on function public.notify_post(public.posts) from public, anon, authenticated;

create or replace function public.posts_notify()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.notified_at is null and new.published_at is not null and new.published_at <= now() then
    perform public.notify_post(new);
  end if;
  return null;
end $$;
revoke execute on function public.posts_notify() from public, anon, authenticated;

drop trigger if exists posts_notify on public.posts;
create trigger posts_notify after insert or update of published_at on public.posts
for each row execute function public.posts_notify();

-- Posts that were already live before this migration don't notify anyone.
update public.posts set notified_at = coalesce(published_at, now())
 where notified_at is null and published_at is not null and published_at <= now();

create or replace function public.notify_due_posts()
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  p public.posts;
  n integer := 0;
begin
  for p in
    select * from public.posts
     where notified_at is null and published_at is not null and published_at <= now()
       and published_at > now() - interval '3 days'
  loop
    perform public.notify_post(p);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.notify_due_posts() from public, anon, authenticated;

-- 2 · @mentions in news comments ------------------------------------------------
create or replace function public.post_comment_mentions()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  target uuid;
begin
  for target in
    select p.id from public.profiles p
     where p.username::text = any(public.mentioned_usernames(new.body))
  loop
    perform public.notify(target, new.user_id, 'post_mention', new.post_id);
  end loop;
  return null;
end $$;
revoke execute on function public.post_comment_mentions() from public, anon, authenticated;

drop trigger if exists post_comments_mentions on public.post_comments;
create trigger post_comments_mentions after insert on public.post_comments
for each row execute function public.post_comment_mentions();

-- 3 · Reviews by people you follow ------------------------------------------------
-- Followers can always see what the author posts, private account or not.
-- At most one unread "friend_review" per author every 3 hours (no floods when
-- someone reviews a whole discography in one sitting).
create or replace function public.reviews_notify_followers()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  insert into public.notifications (recipient_id, actor_id, type, subject_id)
  select f.follower_id, new.user_id, 'friend_review', new.id
    from public.follows f
   where f.followee_id = new.user_id
     and f.follower_id <> new.user_id
     and not public.blocked_pair(f.follower_id, new.user_id)
     and not exists (
       select 1 from public.notifications n
        where n.recipient_id = f.follower_id and n.actor_id = new.user_id
          and n.type = 'friend_review' and n.read_at is null
          and n.created_at > now() - interval '3 hours');
  return null;
end $$;
revoke execute on function public.reviews_notify_followers() from public, anon, authenticated;

drop trigger if exists reviews_notify_followers on public.reviews;
create trigger reviews_notify_followers after insert on public.reviews
for each row execute function public.reviews_notify_followers();

-- 4 · New releases from favourite artists -----------------------------------------
-- The release-radar edge function checks Deezer once a day for the artists
-- people chose as favourites and hands new albums / EPs to record_releases().
create table if not exists public.artist_releases (
  id                uuid primary key default gen_random_uuid(),
  deezer_album_id   bigint not null unique,
  deezer_artist_id  bigint not null,
  artist_name       text not null check (char_length(artist_name) <= 200),
  title             text not null check (char_length(title) <= 300),
  cover_url         text check (cover_url is null or cover_url ~ '^https://'),
  record_type       text not null default 'album' check (record_type in ('album', 'ep')),
  release_date      date not null,
  created_at        timestamptz not null default now()
);
create index if not exists artist_releases_artist on public.artist_releases (deezer_artist_id, release_date desc);

alter table public.artist_releases enable row level security;
drop policy if exists "artist_releases: everyone reads" on public.artist_releases;
create policy "artist_releases: everyone reads" on public.artist_releases
  for select to anon, authenticated using (true);
grant select on public.artist_releases to anon, authenticated;
grant all on public.artist_releases to service_role;

-- Distinct favourite artists (Deezer ids) for the radar to check.
create or replace function public.favourite_artists()
returns table (deezer_id bigint, name text, fans integer)
language sql stable security definer
set search_path = ''
as $$
  select (a->>'deezer_id')::bigint, min(a->>'name'), count(*)::integer
    from public.user_taste t, jsonb_array_elements(t.artists) a
   where a ? 'deezer_id' and (a->>'deezer_id') ~ '^\d{1,12}$'
   group by 1
   order by 3 desc
$$;
revoke execute on function public.favourite_artists() from public, anon, authenticated;
grant execute on function public.favourite_artists() to service_role;

-- Stores releases (ignores ones we already know) and notifies each fan once.
-- p: [{deezer_album_id, deezer_artist_id, artist_name, title, cover_url, record_type, release_date}]
create or replace function public.record_releases(p jsonb)
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  r public.artist_releases;
  n integer := 0;
begin
  for r in
    insert into public.artist_releases (deezer_album_id, deezer_artist_id, artist_name, title, cover_url, record_type, release_date)
    select (x->>'deezer_album_id')::bigint, (x->>'deezer_artist_id')::bigint, left(x->>'artist_name', 200), left(x->>'title', 300),
           nullif(x->>'cover_url', ''), coalesce(x->>'record_type', 'album'), (x->>'release_date')::date
      from jsonb_array_elements(p) x
     where (x->>'release_date')::date between current_date - 14 and current_date
    on conflict (deezer_album_id) do nothing
    returning *
  loop
    insert into public.notifications (recipient_id, actor_id, type, subject_id)
    select t.user_id, null, 'new_release', r.id
      from public.user_taste t
     where t.artists @> jsonb_build_array(jsonb_build_object('deezer_id', r.deezer_artist_id));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.record_releases(jsonb) from public, anon, authenticated;
grant execute on function public.record_releases(jsonb) to service_role;

-- 5 · Schedules (pg_cron where available; local tests skip this) ------------------
-- Every hour: scheduled posts that went live. Every day at 14:10 UTC (8:10 in
-- Mexico City): the release radar, called through pg_net with the shared secret.
do $do$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    return;
  end if;
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname in ('gatefold-due-posts', 'gatefold-release-radar');
  perform cron.schedule('gatefold-due-posts', '7 * * * *', 'select public.notify_due_posts()');
  perform cron.schedule('gatefold-release-radar', '10 14 * * *', 'select public.run_release_radar()');
exception when others then
  raise warning 'pg_cron not set up: %', sqlerrm;
end $do$;

create or replace function public.run_release_radar()
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  secret text;
begin
  if to_regnamespace('net') is null or to_regnamespace('vault') is null then
    return;
  end if;
  execute 'select decrypted_secret from vault.decrypted_secrets where name = $1 limit 1'
    into secret using 'team_notify_secret';
  if secret is null then
    return;
  end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 120000)'
    using 'https://hxxtsanertauqktoumre.supabase.co/functions/v1/release-radar',
          '{}'::jsonb,
          jsonb_build_object('Content-Type', 'application/json', 'x-notify-secret', secret);
end $$;
revoke execute on function public.run_release_radar() from public, anon, authenticated;

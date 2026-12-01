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

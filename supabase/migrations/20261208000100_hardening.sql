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

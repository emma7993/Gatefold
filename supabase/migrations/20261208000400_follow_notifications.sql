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

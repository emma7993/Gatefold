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

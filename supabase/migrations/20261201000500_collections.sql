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

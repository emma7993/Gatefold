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

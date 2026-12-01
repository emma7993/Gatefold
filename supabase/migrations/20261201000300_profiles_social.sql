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


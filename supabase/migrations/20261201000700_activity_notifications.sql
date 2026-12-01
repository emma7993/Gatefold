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

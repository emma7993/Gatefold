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

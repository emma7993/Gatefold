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

-- Gatefold · 17 · phase 5 (social): ratings show up in the following feed.
-- Most people rate from "Agregar" without a diary entry, so a rating gets its
-- own 'rated' activity (one per person + album, refreshed when it changes).

alter type public.activity_verb add value if not exists 'rated';

create or replace function public.activity_from_rating()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    delete from public.activities
     where actor_id = old.user_id and verb = 'rated' and album_id = old.album_id;
  elsif tg_op = 'INSERT' then
    insert into public.activities (actor_id, verb, album_id, subject_id, meta)
    values (new.user_id, 'rated', new.album_id, new.album_id, jsonb_build_object('rating', new.value));
  elsif new.value is distinct from old.value then
    update public.activities
       set meta = meta || jsonb_build_object('rating', new.value), created_at = now()
     where actor_id = new.user_id and verb = 'rated' and album_id = new.album_id;
  end if;
  return null;
end $$;

create trigger ratings_activity after insert or update of value or delete on public.ratings
for each row execute function public.activity_from_rating();

-- Comments are part of the conversation around a review: also tell the people
-- who already commented (not only the author).
create or replace function public.notify_review_thread()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  author uuid;
  other uuid;
begin
  select user_id into author from public.reviews where id = new.review_id;
  for other in
    select distinct c.user_id from public.review_comments c
     where c.review_id = new.review_id and c.user_id <> new.user_id and c.user_id <> author and c.id <> new.id
  loop
    perform public.notify(other, new.user_id, 'review_comment', new.review_id);
  end loop;
  return null;
end $$;

create trigger review_comments_thread after insert on public.review_comments
for each row execute function public.notify_review_thread();

-- Deleting a comment removes its notification to the author.
create or replace function public.unnotify_comment()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  delete from public.notifications n
   where n.actor_id = old.user_id and n.type = 'review_comment' and n.subject_id = old.review_id
     and not exists (select 1 from public.review_comments c
                      where c.review_id = old.review_id and c.user_id = old.user_id and c.id <> old.id);
  return null;
end $$;

create trigger review_comments_unnotify after delete on public.review_comments
for each row execute function public.unnotify_comment();

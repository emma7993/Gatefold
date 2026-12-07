-- Gatefold · 23 · @menciones en reseñas y comentarios → notificación 'mention'.
-- (Apply the ALTER TYPE on its own first: an enum value can't be used in the
-- same transaction that adds it.)
alter type public.notification_type add value if not exists 'mention';

-- Usernames mentioned in a text (lowercase, at most 10).
create or replace function public.mentioned_usernames(body text)
returns text[]
language sql immutable
set search_path = ''
as $$
  select coalesce(array_agg(distinct u) filter (where u is not null), '{}')
    from (select lower(m[1]) as u
            from regexp_matches(coalesce(body, ''), '(?:^|[^a-zA-Z0-9_.@])@([a-zA-Z0-9_.]{3,20})', 'g') as m
           limit 10) s
$$;

-- Notify each mentioned person who can see the author's content.
create or replace function public.notify_mentions(actor uuid, review uuid, body text, skip text[] default '{}')
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  target uuid;
begin
  for target in
    select p.id
      from public.profiles p
      join public.profiles a on a.id = actor
     where p.username::text = any(public.mentioned_usernames(body))
       and not (p.username::text = any(skip))
       and (not a.is_private
            or exists (select 1 from public.follows f where f.follower_id = p.id and f.followee_id = actor))
  loop
    -- A mention says more than "commented": replace that notification.
    delete from public.notifications n
     where n.recipient_id = target and n.actor_id = actor and n.subject_id = review
       and n.type = 'review_comment' and n.read_at is null;
    perform public.notify(target, actor, 'mention', review);
  end loop;
end $$;
revoke execute on function public.notify_mentions(uuid, uuid, text, text[]) from public, anon, authenticated;

create or replace function public.review_comment_mentions()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  perform public.notify_mentions(new.user_id, new.review_id, new.body);
  return null;
end $$;

-- Named to run after the other comment triggers (they fire alphabetically).
create trigger review_comments_zmentions after insert on public.review_comments
for each row execute function public.review_comment_mentions();

create or replace function public.review_mentions()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    -- Only people newly mentioned by the edit.
    perform public.notify_mentions(new.user_id, new.id, new.body, public.mentioned_usernames(old.body));
  else
    perform public.notify_mentions(new.user_id, new.id, new.body);
  end if;
  return null;
end $$;

create trigger reviews_mentions after insert or update of body on public.reviews
for each row execute function public.review_mentions();

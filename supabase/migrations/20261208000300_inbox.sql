-- Gatefold · Mensajes: the records, collections and reviews people send you
-- become conversations, and you can answer with text.
--
-- shares gains kind 'text' (no subject) and read_at. You can write to people
-- you follow, and answer anyone who already wrote to you. Never across a block.

alter table public.shares alter column subject_id drop not null;
alter table public.shares drop constraint if exists shares_kind_check;
alter table public.shares add constraint shares_kind_check
  check (kind in ('album', 'collection', 'review', 'shelf', 'text'));
alter table public.shares add constraint shares_subject_check
  check ((kind = 'text') = (subject_id is null));
alter table public.shares add constraint shares_text_check
  check (kind <> 'text' or char_length(btrim(message)) between 1 and 500);
alter table public.shares add column read_at timestamptz;
create index shares_unread on public.shares (recipient_id) where read_at is null;

drop policy if exists "shares: send to people you follow" on public.shares;
create policy "shares: send to people you follow or who wrote to you" on public.shares
  for insert with check (
    sender_id = (select auth.uid())
    and not public.is_blocked_between((select auth.uid()), recipient_id)
    and (
      exists (select 1 from public.follows f where f.follower_id = (select auth.uid()) and f.followee_id = recipient_id)
      or exists (select 1 from public.shares s where s.sender_id = shares.recipient_id and s.recipient_id = (select auth.uid()))
    )
  );

-- A chat needs a bit more room than "send a record": 200 per hour.
create or replace function public.shares_guard()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.shares
       where sender_id = new.sender_id and created_at > now() - interval '1 hour') >= 200 then
    raise exception 'too many shares' using errcode = '54000';
  end if;
  return new;
end $$;
revoke execute on function public.shares_guard() from public, anon, authenticated;

-- Text replies show up in Mensajes (with its badge), not in Notificaciones.
create or replace function public.shares_notify()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.kind <> 'text' then
    perform public.notify(new.recipient_id, new.sender_id, 'share', new.id);
  end if;
  return null;
end $$;
revoke execute on function public.shares_notify() from public, anon, authenticated;

-- One row per conversation: the other person, the last item and how many are unread.
create or replace function public.inbox_threads()
returns table (other_id uuid, last_id uuid, last_kind text, last_message text, last_from_me boolean, last_at timestamptz, unread integer)
language sql
stable
set search_path = ''
as $$
  with mine as (
    select s.*, case when s.sender_id = (select auth.uid()) then s.recipient_id else s.sender_id end as other
    from public.shares s
    where s.sender_id = (select auth.uid()) or s.recipient_id = (select auth.uid())
  )
  select distinct on (m.other)
    m.other, m.id, m.kind, m.message, m.sender_id = (select auth.uid()), m.created_at,
    (select count(*)::int from mine u where u.other = m.other and u.recipient_id = (select auth.uid()) and u.read_at is null)
  from mine m
  where not public.is_blocked_between((select auth.uid()), m.other)
  order by m.other, m.created_at desc
$$;
revoke execute on function public.inbox_threads() from public, anon;
grant execute on function public.inbox_threads() to authenticated;

-- Opening a conversation marks what they sent you as read.
create or replace function public.mark_thread_read(p_other uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.shares set read_at = now()
  where recipient_id = (select auth.uid()) and sender_id = p_other and read_at is null
$$;
revoke execute on function public.mark_thread_read(uuid) from public, anon;
grant execute on function public.mark_thread_read(uuid) to authenticated;

create or replace function public.inbox_unread()
returns integer
language sql
stable
set search_path = ''
as $$
  select count(*)::int from public.shares s
  where s.recipient_id = (select auth.uid()) and s.read_at is null
    and not public.is_blocked_between((select auth.uid()), s.sender_id)
$$;
revoke execute on function public.inbox_unread() from public, anon;
grant execute on function public.inbox_unread() to authenticated;

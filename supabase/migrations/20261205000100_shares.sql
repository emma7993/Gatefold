-- Gatefold · 20 · "Enviar a un amigo": send a record, collection or review to
-- someone you follow, with an optional message. Arrives as a notification.

alter type public.notification_type add value if not exists 'share';

create table public.shares (
  id            uuid primary key default gen_random_uuid(),
  sender_id     uuid not null references public.profiles on delete cascade default auth.uid(),
  recipient_id  uuid not null references public.profiles on delete cascade,
  kind          text not null check (kind in ('album', 'collection', 'review')),
  subject_id    uuid not null,
  message       text check (char_length(message) <= 500),
  created_at    timestamptz not null default now(),
  check (sender_id <> recipient_id)
);
create index shares_recipient on public.shares (recipient_id, created_at desc);
create index shares_sender on public.shares (sender_id, created_at desc);

alter table public.shares enable row level security;
create policy "shares: parties see" on public.shares
  for select using (sender_id = auth.uid() or recipient_id = auth.uid());
-- Only to people you follow, never across a block.
create policy "shares: send to people you follow" on public.shares
  for insert with check (
    sender_id = auth.uid()
    and exists (select 1 from public.follows f where f.follower_id = auth.uid() and f.followee_id = recipient_id)
    and not public.is_blocked_between(auth.uid(), recipient_id)
  );
create policy "shares: parties delete" on public.shares
  for delete using (sender_id = auth.uid() or recipient_id = auth.uid());
grant select, insert, delete on public.shares to authenticated;
grant all on public.shares to service_role;

-- Anti-spam: at most 60 sends per hour per person.
create or replace function public.shares_guard()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.shares
       where sender_id = new.sender_id and created_at > now() - interval '1 hour') >= 60 then
    raise exception 'too many shares' using errcode = '54000';
  end if;
  return new;
end $$;

create trigger shares_guard before insert on public.shares
for each row execute function public.shares_guard();

create or replace function public.shares_notify()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  perform public.notify(new.recipient_id, new.sender_id, 'share', new.id);
  return null;
end $$;

create trigger shares_notify after insert on public.shares
for each row execute function public.shares_notify();

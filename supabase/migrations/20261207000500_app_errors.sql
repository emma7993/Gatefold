-- Gatefold · automatic error reports (a free, in-house alternative to Sentry).
-- The app calls log_app_error() when something breaks. The same error is
-- grouped by a fingerprint and counted; the team gets ONE email the first
-- time each error appears (through notify_team → team-notify).

create table if not exists public.app_errors (
  fingerprint   text primary key,
  message       text not null,
  stack         text,
  screen        text,
  platform      text,
  app_version   text,
  last_user_id  uuid references public.profiles (id) on delete set null,
  occurrences   integer not null default 1,
  first_seen    timestamptz not null default now(),
  last_seen     timestamptz not null default now()
);
create index if not exists app_errors_last_seen on public.app_errors (last_seen desc);
create index if not exists app_errors_last_user on public.app_errors (last_user_id);

alter table public.app_errors enable row level security;
-- Only the team reads them in the app; writes go through the function below.
drop policy if exists "app_errors: team reads" on public.app_errors;
create policy "app_errors: team reads" on public.app_errors
  for select to authenticated using ((select public.is_staff()));
grant select on public.app_errors to authenticated;
grant all on public.app_errors to service_role;

create or replace function public.log_app_error(
  p_message text,
  p_stack text default null,
  p_screen text default null,
  p_platform text default null,
  p_app_version text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  msg text := left(coalesce(nullif(btrim(p_message), ''), 'Error sin mensaje'), 500);
  -- Same message + same top frame = same error (line numbers in bundles change per release, that's fine).
  fp text := md5(msg || '|' || coalesce(split_part(coalesce(p_stack, ''), E'\n', 2), ''));
begin
  if (select auth.uid()) is null then
    return;
  end if;
  update public.app_errors
     set occurrences = occurrences + 1, last_seen = now(), last_user_id = (select auth.uid()),
         screen = coalesce(left(p_screen, 200), screen)
   where fingerprint = fp;
  if found then
    return;
  end if;
  -- Flood guard: at most 30 new distinct errors per hour (so at most 30 emails).
  if (select count(*) from public.app_errors where first_seen > now() - interval '1 hour') >= 30 then
    return;
  end if;
  insert into public.app_errors (fingerprint, message, stack, screen, platform, app_version, last_user_id)
  values (fp, msg, left(p_stack, 4000), left(p_screen, 200), left(p_platform, 100), left(p_app_version, 50), (select auth.uid()))
  on conflict (fingerprint) do update set occurrences = public.app_errors.occurrences + 1, last_seen = now();
end;
$$;

revoke all on function public.log_app_error(text, text, text, text, text) from public, anon;
grant execute on function public.log_app_error(text, text, text, text, text) to authenticated;

drop trigger if exists app_errors_notify on public.app_errors;
create trigger app_errors_notify after insert on public.app_errors
for each row execute function public.notify_team();

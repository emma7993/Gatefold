-- Gatefold · usage analytics, in-house (no third parties).
--
-- The app records sessions, screen views and a few key actions of signed-in
-- people. Only the team can read them, through analytics_summary(). Rows
-- older than 13 months are deleted. Disclosed in the Aviso de privacidad.

create table public.app_events (
  id          bigint generated always as identity primary key,
  user_id     uuid not null default auth.uid() references public.profiles on delete cascade,
  session_id  uuid not null,
  name        text not null check (name ~ '^[a-z_]{2,40}$'),
  screen      text check (char_length(screen) <= 120),
  props       jsonb not null default '{}'::jsonb check (pg_column_size(props) <= 2000),
  platform    text check (platform in ('web', 'ios', 'android')),
  created_at  timestamptz not null default now()
);
create index app_events_created on public.app_events (created_at);
create index app_events_user on public.app_events (user_id, created_at);

alter table public.app_events enable row level security;
create policy "app_events: send own" on public.app_events
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "app_events: team reads" on public.app_events
  for select to authenticated using ((select public.is_staff()));
grant insert, select on public.app_events to authenticated;

-- Nobody floods it: at most 1000 events per person per hour.
create trigger app_events_limit before insert on public.app_events
  for each row execute function public.limit_inserts_per_hour('user_id', '1000');

-- Everything the team's stats screen shows, in one call.
create or replace function public.analytics_summary(p_days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  days integer := least(greatest(coalesce(p_days, 30), 7), 180);
  since timestamptz := date_trunc('day', now()) - make_interval(days => days - 1);
  result jsonb;
begin
  if not (select public.is_staff()) then
    raise exception 'team only' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'generated_at', now(),
    'users_total', (select count(*) from public.profiles where onboarded_at is not null),
    'users_new_7d', (select count(*) from public.profiles where onboarded_at > now() - interval '7 days'),
    'active_1d', (select count(distinct user_id) from public.app_events where created_at > now() - interval '1 day'),
    'active_7d', (select count(distinct user_id) from public.app_events where created_at > now() - interval '7 days'),
    'active_30d', (select count(distinct user_id) from public.app_events where created_at > now() - interval '30 days'),
    -- Of people who joined 7-60 days ago: how many came back on day 7 or later.
    'retention_d7', (
      select case when count(*) = 0 then null else round(100.0 * count(*) filter (where back) / count(*)) end
      from (
        select p.id, exists (
          select 1 from public.app_events e
          where e.user_id = p.id and e.created_at >= p.onboarded_at + interval '7 days'
        ) as back
        from public.profiles p
        where p.onboarded_at between now() - interval '60 days' and now() - interval '7 days'
      ) x
    ),
    -- Of people who joined in the last 30 days: how many rated or saved a record.
    'activation', (
      select case when count(*) = 0 then null else round(100.0 * count(*) filter (where active) / count(*)) end
      from (
        select p.id, (exists (select 1 from public.ratings r where r.user_id = p.id)
                      or exists (select 1 from public.collection_albums ca where ca.added_by = p.id)) as active
        from public.profiles p
        where p.onboarded_at > now() - interval '30 days'
      ) x
    ),
    'avg_session_min', (
      select round((avg(extract(epoch from (last_at - first_at))) / 60)::numeric, 1)
      from (
        select min(created_at) first_at, max(created_at) last_at
        from public.app_events where created_at > now() - interval '7 days'
        group by session_id having count(*) > 1
      ) s
    ),
    'daily', (
      select coalesce(jsonb_agg(jsonb_build_object('day', d::date, 'users', coalesce(u.users, 0), 'sessions', coalesce(u.sessions, 0)) order by d), '[]'::jsonb)
      from generate_series(since, date_trunc('day', now()), interval '1 day') d
      left join (
        select date_trunc('day', created_at) as d0, count(distinct user_id) users, count(distinct session_id) sessions
        from public.app_events where created_at >= since group by 1
      ) u on u.d0 = d
    ),
    'screens', (
      select coalesce(jsonb_agg(jsonb_build_object('screen', screen, 'views', views, 'users', users) order by views desc), '[]'::jsonb)
      from (
        select screen, count(*) views, count(distinct user_id) users
        from public.app_events
        where name = 'screen_view' and created_at > now() - interval '7 days' and screen is not null
        group by screen order by views desc limit 15
      ) s
    ),
    'events', (
      select coalesce(jsonb_agg(jsonb_build_object('name', name, 'count', n, 'users', users) order by n desc), '[]'::jsonb)
      from (
        select name, count(*) n, count(distinct user_id) users
        from public.app_events
        where name not in ('screen_view', 'session_start') and created_at > now() - interval '7 days'
        group by name order by n desc limit 20
      ) s
    )
  ) into result;

  return result;
end $$;
revoke execute on function public.analytics_summary(integer) from public, anon;
grant execute on function public.analytics_summary(integer) to authenticated;

-- Old events are cleared together with the other housekeeping.
create or replace function public.hit_rate_limit(p_bucket text, p_key text, p_max integer, p_window_seconds integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  w timestamptz := to_timestamp(floor(extract(epoch from now()) / greatest(p_window_seconds, 1)) * greatest(p_window_seconds, 1));
  n integer;
begin
  insert into public.rate_limits as r (bucket, key, window_start, hits)
  values (left(p_bucket, 40), left(p_key, 80), w, 1)
  on conflict (bucket, key, window_start) do update set hits = r.hits + 1
  returning hits into n;

  if random() < 0.02 then
    delete from public.rate_limits where window_start < now() - interval '2 days';
    delete from public.catalog_search_cache
     where fetched_at < now() - interval '8 days'
        or (q like 'home:%' and fetched_at < now() - interval '1 day');
    delete from public.app_events where created_at < now() - interval '13 months';
  end if;
  return n <= p_max;
end $$;
revoke execute on function public.hit_rate_limit(text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.hit_rate_limit(text, text, integer, integer) to service_role;

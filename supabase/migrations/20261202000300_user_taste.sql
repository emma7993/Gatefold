-- Gatefold · 13 · musical profile from the onboarding questionnaire.
--
-- Primary purpose: personalize the home screen (recommendations).
-- Secondary purpose (marketing / audience profiles for advertisers) only with
-- explicit, revocable consent (marketing_consent) — required by Mexico's
-- LFPDPPP for secondary purposes; disclose it in the Aviso de privacidad.
-- Only the person and the service role (internal analytics) can read it.

create table public.user_taste (
  user_id               uuid primary key references public.profiles on delete cascade default auth.uid(),
  genres                jsonb not null default '[]'::jsonb,   -- [{id, name}] Deezer genre ids
  artists               jsonb not null default '[]'::jsonb,   -- [{deezer_id, name, picture}]
  album_ids             uuid[] not null default '{}',          -- favourite albums (also the Top 4)
  formats               text[] not null default '{}',          -- streaming / vinyl / cd / cassette
  collector             text check (collector in ('no', 'starting', 'yes', 'serious')),
  listen_frequency      text check (listen_frequency in ('daily', 'weekly_several', 'weekly', 'sometimes')),
  discovery             text[] not null default '{}',          -- friends, social, playlists, radio, critics, concerts, stores
  decades               text[] not null default '{}',          -- '1960s' … '2020s'
  concerts              text check (concerts in ('often', 'sometimes', 'rarely')),
  age_range             text check (age_range in ('under_18', '18_24', '25_34', '35_44', '45_54', '55_plus')),
  city                  text check (char_length(city) <= 80),
  marketing_consent     boolean not null default false,
  marketing_consent_at  timestamptz,
  completed_at          timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create trigger user_taste_touch before update on public.user_taste
for each row execute function public.touch_updated_at();

-- Record when consent was given (and clear it when withdrawn).
create or replace function public.user_taste_consent()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.marketing_consent and (tg_op = 'INSERT' or not old.marketing_consent) then
    new.marketing_consent_at := now();
  elsif not new.marketing_consent then
    new.marketing_consent_at := null;
  end if;
  return new;
end $$;

create trigger user_taste_consent before insert or update of marketing_consent on public.user_taste
for each row execute function public.user_taste_consent();

alter table public.user_taste enable row level security;
create policy "user_taste: owner only" on public.user_taste
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select, insert, update, delete on public.user_taste to authenticated;
grant all on public.user_taste to service_role;

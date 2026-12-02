-- Gatefold · 10 · cache of MusicBrainz searches (Edge Functions only)

create table public.catalog_search_cache (
  q           text primary key,       -- normalized query
  results     jsonb not null,
  fetched_at  timestamptz not null default now()
);

alter table public.catalog_search_cache enable row level security;
-- No policies: only service_role (Edge Functions) reads and writes it.
grant all on public.catalog_search_cache to service_role;

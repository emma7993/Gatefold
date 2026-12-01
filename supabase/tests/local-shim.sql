-- Minimal stand-in for what a hosted/local Supabase Postgres already provides.
-- ONLY used by scripts/test-db.sh to run migrations + pgTAP tests on a plain
-- Postgres (no Docker). Never apply this to a real Supabase project.

create schema if not exists extensions;
create schema if not exists auth;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin noinherit bypassrls;
  end if;
end $$;

create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  raw_user_meta_data jsonb default '{}'::jsonb,
  created_at timestamptz default now()
);

create or replace function auth.uid() returns uuid
language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

create or replace function auth.role() returns text
language sql stable as $$
  select nullif(current_setting('request.jwt.claim.role', true), '')::text
$$;

grant usage on schema auth, extensions, public to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;

-- Mirror current hosted Supabase: new tables created by postgres only give
-- anon/authenticated TRUNCATE, REFERENCES, TRIGGER (and MAINTAIN). Real
-- SELECT/INSERT/UPDATE/DELETE must come from explicit grants in migrations.
alter default privileges in schema public grant truncate, references, trigger on tables to anon, authenticated, service_role;

-- Gatefold · 22 · Email the team inbox on new beta feedback and reports.
-- A trigger posts the row to the team-notify edge function through pg_net,
-- signed with a shared secret kept in Vault ('team_notify_secret').
-- Without pg_net or the secret (local tests) the trigger does nothing.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net;
  end if;
end $$;

create or replace function public.notify_team()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  secret text;
begin
  if to_regnamespace('net') is null or to_regnamespace('vault') is null then
    return new;
  end if;
  execute 'select decrypted_secret from vault.decrypted_secrets where name = $1 limit 1'
    into secret using 'team_notify_secret';
  if secret is null then
    return new;
  end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3)'
    using 'https://hxxtsanertauqktoumre.supabase.co/functions/v1/team-notify',
          jsonb_build_object('table', tg_table_name, 'record', to_jsonb(new)),
          jsonb_build_object('Content-Type', 'application/json', 'x-notify-secret', secret);
  return new;
exception when others then
  -- Never block a comment or a report because the email failed.
  raise warning 'notify_team: %', sqlerrm;
  return new;
end;
$$;

revoke all on function public.notify_team() from public, anon, authenticated;

drop trigger if exists beta_feedback_notify on public.beta_feedback;
create trigger beta_feedback_notify after insert on public.beta_feedback
for each row execute function public.notify_team();

drop trigger if exists reports_notify on public.reports;
create trigger reports_notify after insert on public.reports
for each row execute function public.notify_team();

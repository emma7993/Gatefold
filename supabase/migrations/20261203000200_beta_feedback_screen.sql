-- Gatefold · 16 · where the beta tester was when they wrote (floating button on
-- every tab) + an inbox view for the team (Supabase dashboard → Table Editor).

alter table public.beta_feedback add column screen text check (char_length(screen) <= 300);

-- Read with the dashboard (postgres) or the service role only.
create view public.beta_feedback_inbox
with (security_invoker = true) as
select f.created_at, p.username, f.area, f.screen, f.message, f.platform, f.app_version, f.id
from public.beta_feedback f
left join public.profiles p on p.id = f.user_id
order by f.created_at desc;

revoke all on public.beta_feedback_inbox from anon, authenticated;
grant select on public.beta_feedback_inbox to service_role;

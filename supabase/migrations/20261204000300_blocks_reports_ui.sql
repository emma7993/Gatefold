-- Gatefold · 19 · block & report from the app.
-- Blocked people are hidden by RLS, so "Cuentas bloqueadas" (to unblock) needs
-- a definer function that returns only *my* blocks.

create or replace function public.my_blocked_profiles()
returns table (id uuid, username text, display_name text, avatar_url text, blocked_at timestamptz)
language sql stable security definer
set search_path = ''
as $$
  select p.id, p.username, p.display_name, p.avatar_url, b.created_at
    from public.blocks b
    join public.profiles p on p.id = b.blocked_id
   where b.blocker_id = auth.uid()
   order by b.created_at desc
$$;
revoke execute on function public.my_blocked_profiles() from public, anon;
grant execute on function public.my_blocked_profiles() to authenticated;

-- One open report per person and thing (tapping twice does not duplicate).
create unique index reports_one_open on public.reports (reporter_id, target_type, target_id) where status = 'open';

-- Team inbox (Supabase dashboard → Table Editor), newest first.
create view public.reports_inbox
with (security_invoker = true) as
select r.created_at, r.status, r.target_type, r.reason,
       rp.username as reporter,
       case r.target_type
         when 'profile' then (select '@' || p.username from public.profiles p where p.id = r.target_id)
         when 'review' then (select '@' || p.username || ': ' || left(v.body, 140) from public.reviews v join public.profiles p on p.id = v.user_id where v.id = r.target_id)
         when 'comment' then (select '@' || p.username || ': ' || left(c.body, 140) from public.review_comments c join public.profiles p on p.id = c.user_id where c.id = r.target_id)
         when 'collection' then (select '@' || p.username || ': ' || c.title from public.collections c join public.profiles p on p.id = c.owner_id where c.id = r.target_id)
       end as target,
       r.target_id, r.id
from public.reports r
left join public.profiles rp on rp.id = r.reporter_id
order by r.created_at desc;

revoke all on public.reports_inbox from anon, authenticated;
grant select on public.reports_inbox to service_role;

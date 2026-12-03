-- Gatefold · 15 · comments from beta testers ("Enviar comentarios").
-- Each person sees only their own; the team reads them with the service role.

create table public.beta_feedback (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid references public.profiles on delete set null default auth.uid(),
  area         text check (area in ('home', 'search', 'album', 'add', 'shelf', 'profile', 'other')),
  message      text not null check (char_length(message) between 1 and 4000),
  app_version  text,
  platform     text,
  created_at   timestamptz not null default now()
);
create index beta_feedback_created on public.beta_feedback (created_at desc);

alter table public.beta_feedback enable row level security;
create policy "beta_feedback: send own" on public.beta_feedback
  for insert with check (user_id = auth.uid());
create policy "beta_feedback: read own" on public.beta_feedback
  for select using (user_id = auth.uid());

grant select, insert on public.beta_feedback to authenticated;
grant all on public.beta_feedback to service_role;

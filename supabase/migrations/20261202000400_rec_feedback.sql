-- Gatefold · 14 · feedback on recommendations ("Más como este" / "No me interesa").
-- Private to the person; read by home-feed (service role) to tune their Home.

create table public.rec_feedback (
  user_id           uuid not null references public.profiles on delete cascade default auth.uid(),
  deezer_album_id   bigint not null,
  deezer_artist_id  bigint,
  kind              text not null check (kind in ('more', 'less')),
  created_at        timestamptz not null default now(),
  primary key (user_id, deezer_album_id)
);
create index rec_feedback_user on public.rec_feedback (user_id, created_at desc);

alter table public.rec_feedback enable row level security;
create policy "rec_feedback: owner only" on public.rec_feedback
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select, insert, update, delete on public.rec_feedback to authenticated;
grant all on public.rec_feedback to service_role;

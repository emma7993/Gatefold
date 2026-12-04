-- Gatefold · 21 · "Enviar a un amigo" también para la colección física:
-- kind 'shelf', subject_id = the owner's profile id.
alter table public.shares drop constraint if exists shares_kind_check;
alter table public.shares add constraint shares_kind_check
  check (kind in ('album', 'collection', 'review', 'shelf'));

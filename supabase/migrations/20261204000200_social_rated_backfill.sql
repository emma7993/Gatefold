-- Gatefold · 18 · existing ratings get their 'rated' activity (separate file:
-- a new enum value can only be used once the previous migration committed).
insert into public.activities (actor_id, verb, album_id, subject_id, meta, created_at)
select r.user_id, 'rated', r.album_id, r.album_id, jsonb_build_object('rating', r.value), r.updated_at
  from public.ratings r
 where not exists (select 1 from public.activities a
                    where a.actor_id = r.user_id and a.verb = 'rated' and a.album_id = r.album_id);

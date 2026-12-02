-- Gatefold · 11 · "Agregar a colección": one save for rating, review,
-- collections (no duplicates), physical copies and "Por escuchar".

create type public.collection_kind as enum ('custom', 'listen_later');

alter table public.collections
  add column kind public.collection_kind not null default 'custom';

-- One "Por escuchar" (listen later) collection per person.
create unique index collections_one_listen_later on public.collections (owner_id) where kind = 'listen_later';

-- Appending to a collection: positions are sortable text ("C" collation).
-- Microsecond timestamps keep appends in order; reordering (phase 4) writes
-- midpoints between neighbours.
create or replace function public.append_position()
returns text
language sql volatile
set search_path = ''
as $$
  select lpad(((extract(epoch from clock_timestamp()) * 1000000)::bigint)::text, 20, '0')
$$;

-- Everything the "Agregar a colección" sheet needs to know about me + album.
create or replace function public.album_state(p_album_id uuid)
returns jsonb
language sql stable
set search_path = ''
as $$
  select jsonb_build_object(
    'rating', (select r.value from public.ratings r where r.user_id = auth.uid() and r.album_id = p_album_id),
    'review', (select jsonb_build_object('id', v.id, 'body', v.body) from public.reviews v
               where v.user_id = auth.uid() and v.album_id = p_album_id order by v.created_at desc limit 1),
    'listens', (select count(*) from public.listens l where l.user_id = auth.uid() and l.album_id = p_album_id),
    'formats', coalesce((select jsonb_agg(distinct s.format) from public.shelf_items s
                         where s.user_id = auth.uid() and s.album_id = p_album_id and s.status = 'owned'), '[]'::jsonb),
    'collections', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', c.id, 'title', c.title, 'kind', c.kind, 'visibility', c.visibility, 'items_count', c.items_count,
               'has_album', exists (select 1 from public.collection_albums ca where ca.collection_id = c.id and ca.album_id = p_album_id))
             order by c.kind desc, c.updated_at desc)
      from public.collections c where c.owner_id = auth.uid()), '[]'::jsonb)
  )
$$;

/*
  save_album: the sheet's single "Guardar / Actualizar".
  null arguments mean "leave as is":
    p_rating            1..10 sets it; p_clear_rating removes it
    p_review            text sets/updates my review; '' deletes it
    p_listen_later      true keeps it in "Por escuchar"; false takes it out
    p_formats           exact set of physical formats I own (vinyl/cd/cassette)
    p_release_id        exact edition (from a barcode scan)
    p_collection_ids    exact set of my custom collections that hold it
    p_new_collection    title of a new collection to create and add it to
    p_log_listen        also write a diary entry for p_listened_on
  An album is never duplicated inside a collection or a format on the shelf:
  saving again updates.
*/
create or replace function public.save_album(
  p_album_id        uuid,
  p_rating          smallint default null,
  p_clear_rating    boolean default false,
  p_review          text default null,
  p_listen_later    boolean default null,
  p_formats         public.media_format[] default null,
  p_release_id      uuid default null,
  p_collection_ids  uuid[] default null,
  p_new_collection  text default null,
  p_log_listen      boolean default false,
  p_listened_on     date default null
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  v_listen uuid;
  v_review uuid;
  v_new uuid;
  v_later uuid;
begin
  if me is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if not exists (select 1 from public.albums where id = p_album_id) then
    raise exception 'album not found' using errcode = 'P0002';
  end if;

  -- rating
  if p_clear_rating then
    delete from public.ratings where user_id = me and album_id = p_album_id;
  elsif p_rating is not null then
    insert into public.ratings (user_id, album_id, value) values (me, p_album_id, p_rating)
    on conflict (user_id, album_id) do update set value = excluded.value;
  end if;

  -- diary entry (optional)
  if p_log_listen then
    insert into public.listens (user_id, album_id, listened_on, is_relisten, rating)
    values (me, p_album_id, coalesce(p_listened_on, current_date),
            exists (select 1 from public.listens where user_id = me and album_id = p_album_id),
            (select value from public.ratings where user_id = me and album_id = p_album_id))
    returning id into v_listen;
  end if;

  -- review: one living review per album, updated in place
  if p_review is not null then
    select id into v_review from public.reviews
     where user_id = me and album_id = p_album_id order by created_at desc limit 1;
    if trim(p_review) = '' then
      if v_review is not null then delete from public.reviews where id = v_review; end if;
    elsif v_review is not null then
      update public.reviews set body = trim(p_review) where id = v_review;
    else
      insert into public.reviews (user_id, album_id, listen_id, body) values (me, p_album_id, v_listen, trim(p_review));
    end if;
  end if;

  -- "Por escuchar"
  if p_listen_later is true then
    select id into v_later from public.collections where owner_id = me and kind = 'listen_later';
    if v_later is null then
      insert into public.collections (owner_id, title, kind, visibility)
      values (me, 'Por escuchar', 'listen_later', 'private') returning id into v_later;
    end if;
    insert into public.collection_albums (collection_id, album_id, position, added_by)
    values (v_later, p_album_id, public.append_position(), me)
    on conflict (collection_id, album_id) do nothing;
  elsif p_listen_later is false then
    delete from public.collection_albums ca using public.collections c
     where ca.collection_id = c.id and c.owner_id = me and c.kind = 'listen_later' and ca.album_id = p_album_id;
  end if;

  -- my collections (custom ones), no duplicates
  if nullif(trim(p_new_collection), '') is not null then
    insert into public.collections (owner_id, title) values (me, left(trim(p_new_collection), 100)) returning id into v_new;
  end if;
  if p_collection_ids is not null then
    delete from public.collection_albums ca using public.collections c
     where ca.collection_id = c.id and c.owner_id = me and c.kind = 'custom'
       and ca.album_id = p_album_id and not (c.id = any (p_collection_ids));
  end if;
  if p_collection_ids is not null or v_new is not null then
    insert into public.collection_albums (collection_id, album_id, position, added_by)
    select c.id, p_album_id, public.append_position(), me
      from public.collections c
     where c.owner_id = me and c.kind = 'custom'
       and (c.id = any (coalesce(p_collection_ids, '{}')) or c.id = v_new)
    on conflict (collection_id, album_id) do nothing;
  end if;

  -- shelf: exactly these formats, one copy each
  if p_formats is not null then
    delete from public.shelf_items
     where user_id = me and album_id = p_album_id and status = 'owned' and not (format = any (p_formats));
    insert into public.shelf_items (user_id, album_id, release_id, format, status, added_via)
    select me, p_album_id,
           (select r.id from public.releases r where r.id = p_release_id and r.format = f),
           f, 'owned', case when p_release_id is not null then 'barcode'::public.added_via else 'search'::public.added_via end
      from unnest(p_formats) as f
     where not exists (select 1 from public.shelf_items s
                        where s.user_id = me and s.album_id = p_album_id and s.status = 'owned' and s.format = f);
    if p_release_id is not null then
      update public.shelf_items s set release_id = p_release_id
        from public.releases r
       where r.id = p_release_id and r.album_id = p_album_id
         and s.user_id = me and s.album_id = p_album_id and s.status = 'owned'
         and s.format = r.format and s.release_id is null;
    end if;
  end if;

  return public.album_state(p_album_id);
end $$;

revoke execute on function public.album_state(uuid) from public, anon;
grant execute on function public.album_state(uuid) to authenticated, service_role;
revoke execute on function public.save_album(uuid, smallint, boolean, text, boolean, public.media_format[], uuid, uuid[], text, boolean, date) from public, anon;
grant execute on function public.save_album(uuid, smallint, boolean, text, boolean, public.media_format[], uuid, uuid[], text, boolean, date) to authenticated, service_role;
grant execute on function public.append_position() to authenticated, service_role;

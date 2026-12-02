-- Gatefold · 12 · Deezer ids (fast, popularity-ranked search) + "Escuchar después"

alter table public.albums  add column deezer_id bigint unique;
alter table public.artists add column deezer_id bigint unique;
alter table public.artists add column image_url_xl text;

-- The listen-later collection is now called "Escuchar después".
update public.collections set title = 'Escuchar después' where kind = 'listen_later' and title = 'Por escuchar';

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

  if p_clear_rating then
    delete from public.ratings where user_id = me and album_id = p_album_id;
  elsif p_rating is not null then
    insert into public.ratings (user_id, album_id, value) values (me, p_album_id, p_rating)
    on conflict (user_id, album_id) do update set value = excluded.value;
  end if;

  if p_log_listen then
    insert into public.listens (user_id, album_id, listened_on, is_relisten, rating)
    values (me, p_album_id, coalesce(p_listened_on, current_date),
            exists (select 1 from public.listens where user_id = me and album_id = p_album_id),
            (select value from public.ratings where user_id = me and album_id = p_album_id))
    returning id into v_listen;
  end if;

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

  if p_listen_later is true then
    select id into v_later from public.collections where owner_id = me and kind = 'listen_later';
    if v_later is null then
      insert into public.collections (owner_id, title, kind, visibility)
      values (me, 'Escuchar después', 'listen_later', 'private') returning id into v_later;
    end if;
    insert into public.collection_albums (collection_id, album_id, position, added_by)
    values (v_later, p_album_id, public.append_position(), me)
    on conflict (collection_id, album_id) do nothing;
  elsif p_listen_later is false then
    delete from public.collection_albums ca using public.collections c
     where ca.collection_id = c.id and c.owner_id = me and c.kind = 'listen_later' and ca.album_id = p_album_id;
  end if;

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

-- Create an empty collection from the Estante tab.
create or replace function public.create_collection(p_title text, p_visibility public.visibility default 'public')
returns uuid
language sql
set search_path = ''
as $$
  insert into public.collections (owner_id, title, visibility)
  values (auth.uid(), left(trim(p_title), 100), p_visibility)
  returning id
$$;
revoke execute on function public.create_collection(text, public.visibility) from public, anon;
grant execute on function public.create_collection(text, public.visibility) to authenticated, service_role;

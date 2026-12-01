-- Gatefold · 08 · function grants + storage buckets

-- Postgres grants EXECUTE to PUBLIC by default. Write RPCs are for signed-in
-- users only; anon (the public web pages) only gets read helpers.
revoke execute on function
  public.follow_user(uuid),
  public.respond_follow_request(uuid, boolean),
  public.set_favorites(uuid[]),
  public.log_listen(uuid, date, boolean, smallint, public.listened_via, text[], text),
  public.mark_notifications_read(),
  public.get_feed(timestamptz, bigint, integer)
from public, anon;

grant execute on function
  public.follow_user(uuid),
  public.respond_follow_request(uuid, boolean),
  public.set_favorites(uuid[]),
  public.log_listen(uuid, date, boolean, smallint, public.listened_via, text[], text),
  public.mark_notifications_read(),
  public.get_feed(timestamptz, bigint, integer)
to authenticated, service_role;

-- Avatars: public read, each user writes only inside "<their uid>/".
-- Guarded so the migration also runs on a plain Postgres in local tests.
do $$
begin
  if to_regclass('storage.buckets') is null then
    raise notice 'storage schema not present, skipping buckets';
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('avatars', 'avatars', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
  on conflict (id) do nothing;

  execute $p$
    create policy "avatars: public read" on storage.objects
      for select using (bucket_id = 'avatars')
  $p$;
  execute $p$
    create policy "avatars: owner writes" on storage.objects
      for insert to authenticated
      with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)
  $p$;
  execute $p$
    create policy "avatars: owner updates" on storage.objects
      for update to authenticated
      using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)
  $p$;
  execute $p$
    create policy "avatars: owner deletes" on storage.objects
      for delete to authenticated
      using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)
  $p$;
end $$;

-- Gatefold · 09 · explicit table privileges
--
-- Newer Supabase projects no longer grant SELECT/INSERT/UPDATE/DELETE on new
-- tables to anon/authenticated automatically (only TRUNCATE, REFERENCES,
-- TRIGGER, MAINTAIN). Every table therefore states its privileges here; RLS
-- policies still decide WHICH rows each role sees or changes.

grant usage on schema public to anon, authenticated, service_role;

-- Edge Functions run as service_role (bypasses RLS, still needs privileges).
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Readable by everyone, including the public web pages (anon) ----------------
grant select on
  public.artists, public.albums, public.album_artists, public.releases,
  public.album_links, public.album_stats,
  public.profiles, public.follows, public.profile_favorites,
  public.ratings, public.listens, public.reviews, public.review_likes, public.review_comments,
  public.collections, public.collection_albums, public.collection_likes,
  public.shelf_items, public.activities
to anon, authenticated;

-- Signed-in users only ---------------------------------------------------------
grant select on
  public.follow_requests, public.blocks, public.reports,
  public.shelf_items_private, public.notifications, public.push_tokens
to authenticated;

-- profiles: only editable columns (role and counters stay protected)
grant update (username, display_name, bio, avatar_url, location, preferred_platform,
              is_private, shelf_public, locale, onboarded_at)
  on public.profiles to authenticated;

-- social graph: inserts go through follow_user(); users can only remove
grant delete on public.follows, public.follow_requests to authenticated;
grant insert, delete on public.blocks to authenticated;
grant insert on public.reports to authenticated;
grant insert, update, delete on public.profile_favorites to authenticated;

-- diary
grant insert, update, delete on public.ratings, public.listens to authenticated;
grant insert, delete on public.reviews to authenticated;
grant update (body) on public.reviews to authenticated;
grant insert, delete on public.review_likes, public.review_comments to authenticated;

-- collections
grant insert, delete on public.collections to authenticated;
grant update (title, description, visibility, is_ranked) on public.collections to authenticated;
grant insert, update, delete on public.collection_albums to authenticated;
grant insert, delete on public.collection_likes to authenticated;

-- shelf
grant insert, update, delete on public.shelf_items, public.shelf_items_private to authenticated;

-- notifications & push
grant delete on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
grant insert, update, delete on public.push_tokens to authenticated;

-- Functions used inside RLS policies or called from the app must be executable
-- by the calling role.
grant execute on function
  public.normalize_text(text), public.slugify(text),
  public.is_blocked_between(uuid, uuid), public.can_see_user(uuid),
  public.can_read_collection(uuid), public.can_see_shelf(uuid),
  public.is_reserved_username(text), public.is_username_available(text),
  public.search_albums(text, integer), public.album_average(public.album_stats),
  public.excerpt(text)
to anon, authenticated, service_role;

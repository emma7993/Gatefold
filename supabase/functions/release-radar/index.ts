// Estrenos: once a day (pg_cron → pg_net, with the shared secret) checks Deezer
// for new albums and EPs by the artists people chose as favourites, and hands
// them to record_releases(), which notifies each fan once. Never called by the app.
import { getJson } from '../_shared/catalog.ts';
import { type DzAlbum, pool, splitArtistAlbums } from '../_shared/deezer.ts';
import { adminClient, json } from '../_shared/http.ts';

const MAX_ARTISTS = 600; // ≈ 2 requests/s, well under Deezer's limit
const DAYS = 14;

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const secret = Deno.env.get('TEAM_NOTIFY_SECRET');
  if (!secret || req.headers.get('x-notify-secret') !== secret) return new Response('Forbidden', { status: 403 });

  const db = adminClient();
  const { data: artists, error } = await db.rpc('favourite_artists');
  if (error) return json({ error: error.message }, 500);
  const list = ((artists ?? []) as { deezer_id: number; name: string }[]).slice(0, MAX_ARTISTS);
  const since = new Date(Date.now() - DAYS * 86400_000).toISOString().slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);

  const found = await pool(list, 4, async (a) => {
    const d = await getJson<{ data?: DzAlbum[] }>(fetch, `https://api.deezer.com/artist/${a.deezer_id}/albums?limit=25`).catch(() => ({ data: [] }));
    const recent = (d.data ?? []).filter((x) => x.release_date && x.release_date >= since && x.release_date <= today);
    if (!recent.length) return [];
    // Same filters as the artist page: no singles, compilations, live or instrumental versions.
    const { albums, eps } = splitArtistAlbums(a.name, recent);
    const keep = new Set([...albums, ...eps].map((x) => x.deezer_id));
    return recent
      .filter((x) => keep.has(x.id))
      .map((x) => ({
        deezer_album_id: x.id,
        deezer_artist_id: a.deezer_id,
        artist_name: a.name,
        title: x.title,
        cover_url: x.cover_xl ?? x.cover_medium ?? null,
        record_type: x.record_type === 'ep' ? 'ep' : 'album',
        release_date: x.release_date,
      }));
  });

  const releases = found.flat();
  if (!releases.length) return json({ artists: list.length, releases: 0, new: 0 });
  const { data: added, error: e2 } = await db.rpc('record_releases', { p: releases });
  if (e2) return json({ error: e2.message }, 500);
  return json({ artists: list.length, releases: releases.length, new: added });
});

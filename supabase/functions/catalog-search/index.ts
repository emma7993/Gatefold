// Search like Spotify: one query → top result, songs, artists, albums
// (Deezer, popularity-ranked, ≈0.3 s), cached 24 h. Albums already in our
// catalog carry their local `id`. type=albums/artists keep the MusicBrainz
// search as a fallback when Deezer is unavailable.
import { normalize, searchAlbums, searchArtists } from '../_shared/catalog.ts';
import { searchAll, type SearchAll } from '../_shared/deezer.ts';
import { adminClient, cors, json, readParams } from '../_shared/http.ts';
import { limitByIp, within } from '../_shared/limits.ts';

const CACHE_HOURS = 24;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });

  const { q, type } = await readParams(req);
  const query = String(q ?? '').trim();
  if (query.length < 2 || query.length > 100) return json({ top: null, artists: [], albums: [], tracks: [] });

  const db = adminClient();
  const limited = await limitByIp(db, req, 'search', 120);
  if (limited) return limited;
  const key = `dz:${normalize(query)}`;

  let result: SearchAll | null = null;
  const { data: cached } = await db.from('catalog_search_cache').select('results, fetched_at').eq('q', key).maybeSingle();
  if (cached && Date.now() - new Date(cached.fetched_at).getTime() < CACHE_HOURS * 3600_000) result = cached.results as SearchAll;

  if (!result) {
    try {
      result = await searchAll(fetch, query);
      // New cache rows are capped per day so nobody can fill the database.
      if ((result.albums.length || result.artists.length || result.tracks.length) && (await within(db, 'search-cache', 'all', 4000, 86400))) {
        await db.from('catalog_search_cache').upsert({ q: key, results: result, fetched_at: new Date().toISOString() });
      }
    } catch {
      // Deezer down: MusicBrainz as a slower fallback.
      const [albums, artists] = await Promise.all([
        type === 'artists' ? [] : searchAlbums(fetch, query, 15).catch(() => []),
        type === 'albums' ? [] : searchArtists(fetch, query, 8).catch(() => []),
      ]);
      return json({ degraded: true, top: null, tracks: [], albums: albums.map((a) => ({ ...a, id: null, deezer_id: null })), artists: [], mb_artists: artists });
    }
  }

  // Attach local ids so known albums open instantly.
  const ids = [...new Set([...result.albums.map((a) => a.deezer_id), ...(result.top?.kind === 'album' ? [result.top.item.deezer_id] : [])])];
  const { data: local } = ids.length ? await db.from('albums').select('id, deezer_id').in('deezer_id', ids) : { data: [] };
  const byDz = new Map((local ?? []).map((a) => [Number(a.deezer_id), a.id]));
  const withId = <T extends { deezer_id: number }>(a: T) => ({ ...a, id: byDz.get(a.deezer_id) ?? null });
  return json({
    top: result.top?.kind === 'album' ? { kind: 'album', item: withId(result.top.item) } : result.top,
    artists: result.artists,
    albums: result.albums.map(withId),
    tracks: result.tracks,
  });
});

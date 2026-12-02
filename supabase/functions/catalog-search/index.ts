// Search: albums (default) or artists. MusicBrainz, re-ranked by popularity,
// cached for 24 h. Albums already in our catalog carry their local `id`.
import { normalize, searchAlbums, searchArtists, type SearchResult } from '../_shared/catalog.ts';
import { adminClient, cors, json, readParams } from '../_shared/http.ts';

const CACHE_HOURS = 24;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });

  const { q, type } = await readParams(req);
  const query = String(q ?? '').trim();
  if (query.length < 2 || query.length > 100) return json({ results: [] });

  const db = adminClient();

  if (type === 'artists') {
    const key = `artists:${normalize(query)}`;
    const { data: cached } = await db.from('catalog_search_cache').select('results, fetched_at').eq('q', key).maybeSingle();
    if (cached && Date.now() - new Date(cached.fetched_at).getTime() < CACHE_HOURS * 3600_000) return json({ results: cached.results });
    try {
      const results = await searchArtists(fetch, query, 12);
      await db.from('catalog_search_cache').upsert({ q: key, results, fetched_at: new Date().toISOString() });
      return json({ results });
    } catch (e) {
      return json({ results: cached?.results ?? [], degraded: true, error: String(e) });
    }
  }

  const key = normalize(query);

  let results: (SearchResult & { id?: string | null })[] | null = null;
  const { data: cached } = await db.from('catalog_search_cache').select('results, fetched_at').eq('q', key).maybeSingle();
  if (cached && Date.now() - new Date(cached.fetched_at).getTime() < CACHE_HOURS * 3600_000) {
    results = cached.results;
  }

  if (!results) {
    try {
      results = await searchAlbums(fetch, query, 15);
      await db.from('catalog_search_cache').upsert({ q: key, results, fetched_at: new Date().toISOString() });
    } catch (e) {
      // MusicBrainz busy or down: fall back to what we already have.
      const { data: local } = await db.rpc('search_albums', { q: query, max_results: 15 });
      return json({
        degraded: true,
        error: String(e),
        results: (local ?? []).map((a: Record<string, unknown>) => ({
          id: a.id, mbid: a.mbid, title: a.title, artist_credit: a.artist_credit,
          year: a.release_date ? Number(String(a.release_date).slice(0, 4)) : null,
          primary_type: a.primary_type, secondary_types: a.secondary_types, cover_thumb_url: a.cover_thumb_url,
        })),
      });
    }
  }

  const mbids = results.map((r) => r.mbid);
  const { data: local } = await db.from('albums').select('id, mbid, cover_thumb_url').in('mbid', mbids);
  const byMbid = new Map((local ?? []).map((a) => [a.mbid, a]));
  return json({
    results: results.map((r) => {
      const l = byMbid.get(r.mbid);
      return { ...r, id: l?.id ?? null, cover_thumb_url: l?.cover_thumb_url ?? r.cover_thumb_url };
    }),
  });
});

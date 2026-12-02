// Artist page: info + studio albums and EPs from MusicBrainz, cached 7 days.
// Albums already in our catalog carry their local `id`.
import { artistPage, type ArtistPage } from '../_shared/catalog.ts';
import { adminClient, cors, json, readParams } from '../_shared/http.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CACHE_DAYS = 7;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });

  const { mbid } = await readParams(req);
  if (typeof mbid !== 'string' || !UUID.test(mbid)) return json({ error: 'mbid required' }, 400);

  const db = adminClient();
  const key = `artistpage:${mbid.toLowerCase()}`;
  const { data: cached } = await db.from('catalog_search_cache').select('results, fetched_at').eq('q', key).maybeSingle();

  let page: ArtistPage | null = null;
  if (cached && Date.now() - new Date(cached.fetched_at).getTime() < CACHE_DAYS * 86400_000) {
    page = cached.results as ArtistPage;
  } else {
    try {
      page = await artistPage(fetch, mbid);
      await db.from('catalog_search_cache').upsert({ q: key, results: page, fetched_at: new Date().toISOString() });
      await db.from('artists').upsert(
        { mbid, name: page.artist.name, disambiguation: page.artist.disambiguation, last_synced_at: new Date().toISOString() },
        { onConflict: 'mbid' },
      );
    } catch (e) {
      if (cached) page = cached.results as ArtistPage;
      else return json({ error: `could not load artist: ${e}` }, 502);
    }
  }

  const mbids = [...page.albums, ...page.eps].map((a) => a.mbid);
  const { data: local } = mbids.length ? await db.from('albums').select('id, mbid, cover_thumb_url').in('mbid', mbids) : { data: [] };
  const byMbid = new Map((local ?? []).map((a) => [a.mbid, a]));
  const withIds = (list: ArtistPage['albums']) =>
    list.map((a) => ({ ...a, id: byMbid.get(a.mbid)?.id ?? null, cover_thumb_url: byMbid.get(a.mbid)?.cover_thumb_url ?? a.cover_thumb_url }));
  return json({ artist: page.artist, albums: withIds(page.albums), eps: withIds(page.eps) });
});

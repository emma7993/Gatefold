// Artist page: info + studio albums and EPs from MusicBrainz, cached 7 days.
// Albums already in our catalog carry their local `id`.
import { artistPage, type ArtistPage } from '../_shared/catalog.ts';
import { artistPageDeezer } from '../_shared/deezer.ts';
import { adminClient, cors, json, readParams } from '../_shared/http.ts';
import { limitByIp, within } from '../_shared/limits.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CACHE_DAYS = 7;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });

  const { mbid } = await readParams(req);
  const db = adminClient();
  const limited = await limitByIp(db, req, 'artist', 60);
  if (limited) return limited;
  const canCache = () => within(db, 'artist-cache', 'all', 2000, 86400);

  // Deezer artists ("dz-6474027"): fast, popularity-aware discography.
  const dzMatch = typeof mbid === 'string' ? mbid.match(/^dz-(\d+)$/) : null;
  if (dzMatch) {
    const key = `dzartist:${dzMatch[1]}`;
    const { data: hit } = await db.from('catalog_search_cache').select('results, fetched_at').eq('q', key).maybeSingle();
    let page = hit && Date.now() - new Date(hit.fetched_at).getTime() < 86400_000 ? hit.results : null;
    if (!page) {
      try {
        page = await artistPageDeezer(fetch, Number(dzMatch[1]));
        if (hit || (await canCache())) await db.from('catalog_search_cache').upsert({ q: key, results: page, fetched_at: new Date().toISOString() });
      } catch (e) {
        if (hit) page = hit.results;
        else return json({ error: `could not load artist: ${e}` }, 502);
      }
    }
    const all = [...page.albums, ...page.eps, ...page.singles] as { deezer_id: number }[];
    const { data: local } = all.length ? await db.from('albums').select('id, deezer_id').in('deezer_id', all.map((a) => a.deezer_id)) : { data: [] };
    const byDz = new Map((local ?? []).map((a) => [Number(a.deezer_id), a.id]));
    const withIds = (list: { deezer_id: number }[]) => list.map((a) => ({ ...a, id: byDz.get(a.deezer_id) ?? null }));
    return json({ source: 'deezer', artist: page.artist, albums: withIds(page.albums), eps: withIds(page.eps), singles: withIds(page.singles) });
  }

  if (typeof mbid !== 'string' || !UUID.test(mbid)) return json({ error: 'mbid required' }, 400);
  const key = `artistpage:${mbid.toLowerCase()}`;
  const { data: cached } = await db.from('catalog_search_cache').select('results, fetched_at').eq('q', key).maybeSingle();

  let page: ArtistPage | null = null;
  if (cached && Date.now() - new Date(cached.fetched_at).getTime() < CACHE_DAYS * 86400_000) {
    page = cached.results as ArtistPage;
  } else {
    try {
      page = await artistPage(fetch, mbid);
      if (cached || (await canCache())) {
        await db.from('catalog_search_cache').upsert({ q: key, results: page, fetched_at: new Date().toISOString() });
      }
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

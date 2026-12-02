// Import (or refresh) one album from MusicBrainz into our catalog and return
// its local id. Albums synced in the last 30 days are returned as-is.
import { importAlbum } from '../_shared/catalog.ts';
import { adminClient, cors, json, readParams } from '../_shared/http.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FRESH_DAYS = 30;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });

  const { mbid, force } = await readParams(req);
  if (typeof mbid !== 'string' || !UUID.test(mbid)) return json({ error: 'mbid required' }, 400);

  const db = adminClient();
  const { data: existing } = await db.from('albums').select('id, last_synced_at').eq('mbid', mbid).maybeSingle();
  if (existing && !force && existing.last_synced_at && Date.now() - new Date(existing.last_synced_at).getTime() < FRESH_DAYS * 86400_000) {
    return json({ id: existing.id, cached: true });
  }

  let imp;
  try {
    imp = await importAlbum(fetch, mbid);
  } catch (e) {
    if (existing) return json({ id: existing.id, cached: true, stale: true });
    return json({ error: `could not import album: ${e}` }, 502);
  }

  const now = new Date().toISOString();

  const { data: artists, error: artistsError } = await db
    .from('artists')
    .upsert(
      imp.artists.map((a) => ({ mbid: a.mbid, name: a.name, sort_name: a.sort_name, disambiguation: a.disambiguation, last_synced_at: now })),
      { onConflict: 'mbid' },
    )
    .select('id, mbid');
  if (artistsError) return json({ error: artistsError.message }, 500);

  const { data: album, error: albumError } = await db
    .from('albums')
    .upsert({ ...imp.album, last_synced_at: now }, { onConflict: 'mbid' })
    .select('id')
    .single();
  if (albumError) return json({ error: albumError.message }, 500);

  const artistId = new Map((artists ?? []).map((a) => [a.mbid, a.id]));
  await db.from('album_artists').delete().eq('album_id', album.id);
  if (imp.artists.length) {
    await db.from('album_artists').insert(
      imp.artists.map((a) => ({ album_id: album.id, artist_id: artistId.get(a.mbid), position: a.position, join_phrase: a.join_phrase })),
    );
  }

  if (imp.release) {
    const { data: release } = await db
      .from('releases')
      .upsert({ ...imp.release, album_id: album.id, last_synced_at: now }, { onConflict: 'mbid' })
      .select('id')
      .single();
    if (release) await db.from('albums').update({ canonical_release_id: release.id }).eq('id', album.id);
  }

  await db.from('album_links').upsert(
    Object.entries(imp.links).map(([platform, l]) => ({
      album_id: album.id,
      platform,
      url: l.url,
      external_id: l.external_id ?? null,
      source: l.source,
      is_search_fallback: l.is_search_fallback,
      checked_at: now,
    })),
    { onConflict: 'album_id,platform' },
  );

  return json({ id: album.id, cached: false });
});

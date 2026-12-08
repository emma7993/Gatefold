// Album into our catalog → local id.
//   { deezer_id }  instant import from Deezer (enriched in the background)
//   { mbid }       import from MusicBrainz (slower; barcode scans, old links)
import { adminClient, cors, json, readParams } from '../_shared/http.ts';
import { limitByIp, within } from '../_shared/limits.ts';
import { importAndStore, importFromDeezer } from '../_shared/store.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const { mbid, deezer_id, force } = await readParams(req);
  const db = adminClient();
  const limited = await limitByIp(db, req, 'album', 60);
  if (limited) return limited;
  try {
    const dz = Number(deezer_id);
    const byMbid = typeof mbid === 'string' && UUID.test(mbid);
    if (!(Number.isInteger(dz) && dz > 0) && !byMbid) return json({ error: 'deezer_id or mbid required' }, 400);
    // New albums (and forced refreshes) are capped per day across everyone.
    const { data: known } = await (dz > 0 ? db.from('albums').select('id').eq('deezer_id', dz) : db.from('albums').select('id').eq('mbid', mbid as string)).maybeSingle();
    if ((!known || force) && !(await within(db, 'album-import', 'all', 1500, 86400))) return json({ error: 'rate_limited' }, 429);
    if (dz > 0) return json(await importFromDeezer(db, dz));
    return json(await importAndStore(db, mbid as string, { force: Boolean(force) }));
  } catch (e) {
    return json({ error: `could not import album: ${e}` }, 502);
  }
});

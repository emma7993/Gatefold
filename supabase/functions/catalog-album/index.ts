// Album into our catalog → local id.
//   { deezer_id }  instant import from Deezer (enriched in the background)
//   { mbid }       import from MusicBrainz (slower; barcode scans, old links)
import { adminClient, cors, json, readParams } from '../_shared/http.ts';
import { importAndStore, importFromDeezer } from '../_shared/store.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const { mbid, deezer_id, force } = await readParams(req);
  const db = adminClient();
  try {
    const dz = Number(deezer_id);
    if (Number.isInteger(dz) && dz > 0) return json(await importFromDeezer(db, dz));
    if (typeof mbid === 'string' && UUID.test(mbid)) return json(await importAndStore(db, mbid, { force: Boolean(force) }));
    return json({ error: 'deezer_id or mbid required' }, 400);
  } catch (e) {
    return json({ error: `could not import album: ${e}` }, 502);
  }
});

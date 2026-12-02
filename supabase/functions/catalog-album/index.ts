// Import (or refresh) one album from MusicBrainz into our catalog and return
// its local id. Albums synced in the last 30 days are returned as-is.
import { adminClient, cors, json, readParams } from '../_shared/http.ts';
import { importAndStore } from '../_shared/store.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const { mbid, force } = await readParams(req);
  if (typeof mbid !== 'string' || !UUID.test(mbid)) return json({ error: 'mbid required' }, 400);
  try {
    return json(await importAndStore(adminClient(), mbid, { force: Boolean(force) }));
  } catch (e) {
    return json({ error: `could not import album: ${e}` }, 502);
  }
});

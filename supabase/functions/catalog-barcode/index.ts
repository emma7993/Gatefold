// Barcode scan → album (imported if needed) + the exact edition when known.
import { lookupBarcode } from '../_shared/catalog.ts';
import { adminClient, cors, json, readParams } from '../_shared/http.ts';
import { importAndStore, storeRelease } from '../_shared/store.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const { code } = await readParams(req);
  const digits = String(code ?? '').replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 14) return json({ error: 'invalid barcode' }, 400);

  const db = adminClient();

  // Already scanned by someone? Our own releases table answers instantly.
  const { data: known } = await db.from('releases').select('id, album_id, format').in('barcode', [digits, digits.replace(/^0/, ''), `0${digits}`]).limit(1).maybeSingle();
  if (known) return json({ id: known.album_id, release_id: known.id, format: known.format, cached: true });

  try {
    const hit = await lookupBarcode(fetch, digits);
    if (!hit) return json({ error: 'not_found' }, 404);
    const { id } = await importAndStore(db, hit.rgMbid);
    const releaseId = hit.release ? await storeRelease(db, id, hit.release) : null;
    return json({ id, release_id: releaseId, format: hit.release?.format ?? null, cached: false });
  } catch (e) {
    return json({ error: `lookup failed: ${e}` }, 502);
  }
});

// Barcode scan → album (instant via Deezer when it knows the UPC) + the exact
// physical edition from MusicBrainz (format, country, label), looked up in parallel.
import { barcodeVariants, lookupBarcode, mbReleaseByBarcode } from '../_shared/catalog.ts';
import { deezerAlbumByUpc } from '../_shared/deezer.ts';
import { adminClient, cors, json, readParams } from '../_shared/http.ts';
import { limitByIp, within } from '../_shared/limits.ts';
import { importAndStore, importFromDeezer, storeRelease } from '../_shared/store.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const { code } = await readParams(req);
  const variants = barcodeVariants(String(code ?? ''));
  if (!variants.length) return json({ error: 'invalid barcode' }, 400);

  const db = adminClient();
  const limited = await limitByIp(db, req, 'barcode', 30);
  if (limited) return limited;
  const { data: known } = await db.from('releases').select('id, album_id, format').in('barcode', variants).neq('format', 'digital').limit(1).maybeSingle();
  if (known) return json({ id: known.album_id, release_id: known.id, format: known.format, cached: true });
  if (!(await within(db, 'album-import', 'all', 1500, 86400))) return json({ error: 'rate_limited' }, 429);

  try {
    const [edition, dzId] = await Promise.all([
      mbReleaseByBarcode(fetch, variants[0]).catch(() => null),
      (async () => {
        for (const v of variants) {
          const id = await deezerAlbumByUpc(fetch, v);
          if (id) return id;
        }
        return null;
      })(),
    ]);

    let albumId: string | null = null;
    if (dzId) albumId = (await importFromDeezer(db, dzId)).id;
    else if (edition) albumId = (await importAndStore(db, edition.rgMbid)).id;
    else {
      const fallback = await lookupBarcode(fetch, variants[0]);
      if (fallback) albumId = (await importAndStore(db, fallback.rgMbid)).id;
    }
    if (!albumId) return json({ error: 'not_found' }, 404);

    const releaseId = edition?.release ? await storeRelease(db, albumId, edition.release) : null;
    return json({ id: albumId, release_id: releaseId, format: edition?.release?.format ?? null, cached: false });
  } catch (e) {
    return json({ error: `lookup failed: ${e}` }, 502);
  }
});

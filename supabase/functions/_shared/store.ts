// Writes an imported album into the catalog tables (service role only).
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

import { importAlbum, type AlbumImport } from './catalog.ts';

const FRESH_DAYS = 30;

/** Local album id for a MusicBrainz release group, importing/refreshing it if needed. */
export async function importAndStore(db: SupabaseClient, mbid: string, opts: { force?: boolean } = {}): Promise<{ id: string; cached: boolean }> {
  const { data: existing } = await db.from('albums').select('id, last_synced_at').eq('mbid', mbid).maybeSingle();
  if (existing && !opts.force && existing.last_synced_at && Date.now() - new Date(existing.last_synced_at).getTime() < FRESH_DAYS * 86400_000) {
    return { id: existing.id, cached: true };
  }

  let imp: AlbumImport;
  try {
    imp = await importAlbum(fetch, mbid);
  } catch (e) {
    if (existing) return { id: existing.id, cached: true };
    throw e;
  }
  const now = new Date().toISOString();

  const { data: artists, error: artistsError } = await db
    .from('artists')
    .upsert(
      imp.artists.map((a) => ({ mbid: a.mbid, name: a.name, sort_name: a.sort_name, disambiguation: a.disambiguation, last_synced_at: now })),
      { onConflict: 'mbid' },
    )
    .select('id, mbid');
  if (artistsError) throw new Error(artistsError.message);

  const { data: album, error: albumError } = await db
    .from('albums')
    .upsert({ ...imp.album, last_synced_at: now }, { onConflict: 'mbid' })
    .select('id')
    .single();
  if (albumError) throw new Error(albumError.message);

  const artistId = new Map((artists ?? []).map((a) => [a.mbid, a.id]));
  await db.from('album_artists').delete().eq('album_id', album.id);
  if (imp.artists.length) {
    await db.from('album_artists').insert(
      imp.artists.map((a) => ({ album_id: album.id, artist_id: artistId.get(a.mbid), position: a.position, join_phrase: a.join_phrase })),
    );
  }

  if (imp.release) {
    const id = await storeRelease(db, album.id, imp.release);
    if (id) await db.from('albums').update({ canonical_release_id: id }).eq('id', album.id);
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

  return { id: album.id, cached: false };
}

export async function storeRelease(db: SupabaseClient, albumId: string, release: NonNullable<AlbumImport['release']>): Promise<string | null> {
  const { data } = await db
    .from('releases')
    .upsert({ ...release, album_id: albumId, last_synced_at: new Date().toISOString() }, { onConflict: 'mbid' })
    .select('id')
    .single();
  return data?.id ?? null;
}

// ---------------------------------------------------------------------------
// Instant import from Deezer, enriched with MusicBrainz/Apple in the background.

import { barcodeVariants, coreTitle, lookupBarcode, PLATFORMS, resolveLinks, searchAlbums, searchUrl, bestMatch } from './catalog.ts';
import { albumFromDeezer, type DzAlbumImport } from './deezer.ts';

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;

function background(p: Promise<unknown>) {
  const safe = p.catch((e) => console.error('background enrichment failed', e));
  if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(safe);
}

/** Local album id for a Deezer album. Never duplicates an album we already have. */
export async function importFromDeezer(db: SupabaseClient, deezerId: number): Promise<{ id: string; cached: boolean }> {
  const { data: byDeezer } = await db.from('albums').select('id').eq('deezer_id', deezerId).maybeSingle();
  if (byDeezer) return { id: byDeezer.id, cached: true };

  const dz = await albumFromDeezer(fetch, deezerId);

  // Same album already imported from MusicBrainz? (its Deezer link, or its barcode)
  const { data: byLink } = await db.from('album_links').select('album_id').eq('platform', 'deezer').eq('external_id', String(deezerId)).limit(1).maybeSingle();
  let existing = byLink?.album_id as string | undefined;
  if (!existing && dz.upc) {
    const { data: byUpc } = await db.from('releases').select('album_id').in('barcode', barcodeVariants(dz.upc)).limit(1).maybeSingle();
    existing = byUpc?.album_id;
  }
  if (existing) {
    await db.from('albums').update({ deezer_id: deezerId }).eq('id', existing).is('deezer_id', null);
    return { id: existing, cached: true };
  }

  const { data: artist } = await db
    .from('artists')
    .upsert({ deezer_id: dz.artist.deezer_id, name: dz.artist.name, image_url_xl: dz.artist.picture }, { onConflict: 'deezer_id' })
    .select('id')
    .single();

  const { data: album, error } = await db
    .from('albums')
    .upsert(
      {
        deezer_id: dz.deezer_id,
        title: dz.title,
        artist_credit: dz.artist.name,
        primary_type: dz.primary_type,
        secondary_types: dz.secondary_types,
        release_date: dz.release_date,
        release_date_precision: dz.release_date ? 'day' : null,
        cover_url: dz.cover_url,
        cover_thumb_url: dz.cover_thumb_url,
        genres: dz.genres,
        tracklist: dz.tracklist,
      },
      { onConflict: 'deezer_id' },
    )
    .select('id')
    .single();
  if (error || !album) throw new Error(error?.message ?? 'insert failed');

  if (artist) await db.from('album_artists').upsert({ album_id: album.id, artist_id: artist.id, position: 0, join_phrase: '' });
  if (dz.upc) {
    const { data: rel } = await db.from('releases').insert({ album_id: album.id, title: dz.title, format: 'digital', barcode: dz.upc, release_date: dz.release_date }).select('id').single();
    if (rel) await db.from('albums').update({ canonical_release_id: rel.id }).eq('id', album.id);
  }
  await db.from('album_links').upsert(
    PLATFORMS.map((p) =>
      p === 'deezer'
        ? { album_id: album.id, platform: p, url: dz.link, external_id: String(dz.deezer_id), source: 'deezer_api', is_search_fallback: false }
        : { album_id: album.id, platform: p, url: searchUrl(p, dz.artist.name, dz.title), source: 'search', is_search_fallback: true },
    ),
    { onConflict: 'album_id,platform' },
  );

  background(enrichFromMusicBrainz(db, album.id, dz));
  return { id: album.id, cached: false };
}

/** Adds MusicBrainz ids/genres and exact Apple/Spotify links to a Deezer-born album. */
export async function enrichFromMusicBrainz(db: SupabaseClient, albumId: string, dz: DzAlbumImport) {
  let rgMbid: string | null = null;
  if (dz.upc) rgMbid = (await lookupBarcode(fetch, dz.upc).catch(() => null))?.rgMbid ?? null;
  if (!rgMbid) {
    const results = await searchAlbums(fetch, `${dz.artist.name} ${coreTitle(dz.title)}`, 10).catch(() => []);
    rgMbid = bestMatch(results.map((r) => ({ title: r.title, artist: r.artist_credit, url: r.mbid, id: r.mbid })), dz.title, dz.artist.name)?.id ?? null;
  }

  const update: Record<string, unknown> = { last_synced_at: new Date().toISOString() };
  let links = (await resolveLinks(fetch, { title: dz.title, artist: dz.artist.name, barcode: dz.upc, relationUrls: [] })).links;

  if (rgMbid) {
    const { data: taken } = await db.from('albums').select('id').eq('mbid', rgMbid).maybeSingle();
    if (!taken) {
      const imp = await importAlbum(fetch, rgMbid).catch(() => null);
      if (imp) {
        update.mbid = rgMbid;
        update.discogs_master_id = imp.album.discogs_master_id;
        if (imp.album.genres.length) update.genres = imp.album.genres;
        if (!dz.tracklist.length) update.tracklist = imp.album.tracklist;
        links = imp.links;
      }
    }
  }
  await db.from('albums').update(update).eq('id', albumId);

  // Only upgrade search links to exact ones; never touch the Deezer link.
  const exact = Object.entries(links).filter(([p, l]) => p !== 'deezer' && !l.is_search_fallback);
  if (exact.length) {
    await db.from('album_links').upsert(
      exact.map(([platform, l]) => ({ album_id: albumId, platform, url: l.url, external_id: l.external_id ?? null, source: l.source, is_search_fallback: false })),
      { onConflict: 'album_id,platform' },
    );
  }
}

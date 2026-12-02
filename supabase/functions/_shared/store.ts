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

import { router } from 'expo-router';

import { supabase } from './supabase';

/**
 * Local id of an album, importing it from MusicBrainz first (catalog-album)
 * when it is not in our catalog yet. Null if the import failed.
 */
export type AlbumRef = { id?: string | null; mbid?: string | null; deezer_id?: number | null };

export async function ensureAlbumId(album: AlbumRef): Promise<string | null> {
  if (album.id) return album.id;
  const body = album.deezer_id ? { deezer_id: album.deezer_id } : album.mbid ? { mbid: album.mbid } : null;
  if (!body) return null;
  const { data, error } = await supabase.functions.invoke<{ id: string }>('catalog-album', { body });
  if (error || !data?.id) return null;
  return data.id;
}

/** Open an album page (importing it first if needed). */
export async function openAlbum(album: AlbumRef): Promise<string | null> {
  const id = await ensureAlbumId(album);
  if (id) router.push({ pathname: '/album/[id]', params: { id } });
  return id;
}

/** Today's date in the person's own timezone, as YYYY-MM-DD. */
export function localDate(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Stable key for a result (local id, Deezer id or MusicBrainz id). */
export const albumKey = (a: AlbumRef) => a.id ?? (a.deezer_id ? `dz${a.deezer_id}` : (a.mbid ?? ''));

import { router } from 'expo-router';

import { supabase } from './supabase';

/**
 * Local id of an album, importing it from MusicBrainz first (catalog-album)
 * when it is not in our catalog yet. Null if the import failed.
 */
export async function ensureAlbumId(album: { id?: string | null; mbid: string }): Promise<string | null> {
  if (album.id) return album.id;
  const { data, error } = await supabase.functions.invoke<{ id: string }>('catalog-album', { body: { mbid: album.mbid } });
  if (error || !data?.id) return null;
  return data.id;
}

/** Open an album page (importing it first if needed). */
export async function openAlbum(album: { id?: string | null; mbid: string }): Promise<string | null> {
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

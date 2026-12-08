// Mensajes: what people send you (records, collections, reviews, shelves) and
// text replies, grouped by person. Backed by public.shares.
import { router } from 'expo-router';

import { supabase } from '@/lib/supabase';

export type ShareKind = 'album' | 'collection' | 'review' | 'shelf' | 'text';
export type Message = {
  id: string;
  sender_id: string;
  recipient_id: string;
  kind: ShareKind;
  subject_id: string | null;
  message: string | null;
  created_at: string;
  read_at: string | null;
  // Filled in for shared items:
  title?: string | null;
  subtitle?: string | null;
  cover?: string | null;
  route?: string | null; // username for 'shelf'
};

export async function inboxUnread(): Promise<number> {
  const { data } = await supabase.rpc('inbox_unread');
  return typeof data === 'number' ? data : 0;
}

/** Adds title / cover to shared items so they can be shown as cards. */
export async function describe(messages: Message[]): Promise<Message[]> {
  const ids = (k: ShareKind) => [...new Set(messages.filter((m) => m.kind === k && m.subject_id).map((m) => m.subject_id!))];
  type AlbumRow = { id: string; title: string; artist_credit: string; cover_thumb_url: string | null; cover_url: string | null };
  const [a, c, r, u] = await Promise.all([
    ids('album').length ? supabase.from('albums').select('id, title, artist_credit, cover_thumb_url, cover_url').in('id', ids('album')).returns<AlbumRow[]>() : Promise.resolve({ data: [] as AlbumRow[] }),
    ids('collection').length
      ? supabase.from('collections').select('id, title, items_count, collection_albums(album:albums(cover_thumb_url))').in('id', ids('collection')).limit(1, { referencedTable: 'collection_albums' }).returns<{ id: string; title: string; items_count: number; collection_albums: { album: { cover_thumb_url: string | null } | null }[] }[]>()
      : Promise.resolve({ data: [] as { id: string; title: string; items_count: number; collection_albums: { album: { cover_thumb_url: string | null } | null }[] }[] }),
    ids('review').length
      ? supabase.from('reviews').select('id, body, album:albums(title, artist_credit, cover_thumb_url, cover_url)').in('id', ids('review')).returns<{ id: string; body: string; album: Omit<AlbumRow, 'id'> | null }[]>()
      : Promise.resolve({ data: [] as { id: string; body: string; album: Omit<AlbumRow, 'id'> | null }[] }),
    ids('shelf').length ? supabase.from('profiles').select('id, username').in('id', ids('shelf')) : Promise.resolve({ data: [] as { id: string; username: string | null }[] }),
  ]);
  const albums = new Map((a.data ?? []).map((x) => [x.id, x]));
  const cols = new Map((c.data ?? []).map((x) => [x.id, x]));
  const revs = new Map((r.data ?? []).map((x) => [x.id, x]));
  const owners = new Map((u.data ?? []).map((x) => [x.id, x.username]));
  return messages.map((m) => {
    if (!m.subject_id) return m;
    if (m.kind === 'album') {
      const x = albums.get(m.subject_id);
      return { ...m, title: x?.title ?? null, subtitle: x?.artist_credit ?? null, cover: x?.cover_thumb_url ?? x?.cover_url ?? null };
    }
    if (m.kind === 'collection') {
      const x = cols.get(m.subject_id);
      return { ...m, title: x?.title ?? null, cover: x?.collection_albums?.[0]?.album?.cover_thumb_url ?? null };
    }
    if (m.kind === 'review') {
      const x = revs.get(m.subject_id);
      return { ...m, title: x?.album?.title ?? null, subtitle: x?.body ?? null, cover: x?.album?.cover_thumb_url ?? x?.album?.cover_url ?? null };
    }
    if (m.kind === 'shelf') return { ...m, title: owners.get(m.subject_id) ?? null, route: owners.get(m.subject_id) ?? null };
    return m;
  });
}

export function openShared(m: Message) {
  if (!m.subject_id) return;
  if (m.kind === 'album') router.push({ pathname: '/album/[id]', params: { id: m.subject_id } });
  else if (m.kind === 'collection') router.push({ pathname: '/collection/[id]', params: { id: m.subject_id } });
  else if (m.kind === 'review') router.push({ pathname: '/review/[id]', params: { id: m.subject_id } });
  else if (m.kind === 'shelf' && m.route) router.push({ pathname: '/physical/[username]', params: { username: m.route } });
}

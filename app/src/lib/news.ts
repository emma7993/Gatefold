import { supabase } from './supabase';

export type PostKind = 'article' | 'list' | 'event' | 'news';
export const POST_KINDS: PostKind[] = ['article', 'list', 'event', 'news'];

export type Post = {
  id: string;
  kind: PostKind;
  title: string;
  dek: string | null;
  body: string;
  cover_url: string | null;
  album_ids: string[];
  event_starts_at: string | null;
  event_place: string | null;
  event_url: string | null;
  published_at: string | null;
  updated_at: string;
  likes_count: number;
  comments_count: number;
  author: { username: string | null; display_name: string | null } | null;
};

export type PostAlbum = { id: string; title: string; artist_credit: string; cover_url: string | null; cover_thumb_url: string | null; release_date: string | null };

export const POST_SELECT =
  'id, kind, title, dek, body, cover_url, album_ids, event_starts_at, event_place, event_url, published_at, updated_at, likes_count, comments_count, author:profiles!posts_author_id_fkey(username, display_name)';

/** Albums by id, in the order given (a list's ranking). */
export async function albumsInOrder(ids: string[]): Promise<PostAlbum[]> {
  if (!ids.length) return [];
  const { data } = await supabase
    .from('albums')
    .select('id, title, artist_credit, cover_url, cover_thumb_url, release_date')
    .in('id', ids)
    .returns<PostAlbum[]>();
  const byId = new Map((data ?? []).map((a) => [a.id, a]));
  return ids.map((id) => byId.get(id)).filter((a): a is PostAlbum => Boolean(a));
}

/** Cover for a post: its own image, else the first album's cover. */
export function postCover(post: Pick<Post, 'cover_url' | 'album_ids'>, albums: Map<string, PostAlbum>) {
  if (post.cover_url) return post.cover_url;
  const first = post.album_ids.map((id) => albums.get(id)).find(Boolean);
  return first ? (first.cover_url ?? first.cover_thumb_url) : null;
}

export function isPublished(post: Pick<Post, 'published_at'>) {
  return Boolean(post.published_at && new Date(post.published_at) <= new Date());
}

export function formatDay(iso: string, withTime = false) {
  return new Intl.DateTimeFormat(undefined, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    ...(withTime ? { hour: 'numeric', minute: '2-digit' } : {}),
  }).format(new Date(iso));
}

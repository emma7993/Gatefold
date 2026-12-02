// Gatefold · Deezer: fast (≈0.3 s), popularity-ranked search like Spotify,
// artist discographies and full albums. Public API, no key.
// MusicBrainz still enriches albums afterwards (genres, ids, Apple links).

import { coreTitle, getJson, normalize, type Http, type Track } from './catalog.ts';

const DZ = 'https://api.deezer.com';

type DzArtistRef = { id: number; name: string; picture_medium?: string; picture_xl?: string };
export type DzArtist = DzArtistRef & { nb_fan?: number; nb_album?: number; link?: string };
export type DzAlbum = {
  id: number;
  title: string;
  cover_medium?: string;
  cover_xl?: string;
  record_type?: string; // album | ep | single | compile
  release_date?: string;
  fans?: number;
  upc?: string;
  link?: string;
  explicit_lyrics?: boolean;
  artist?: DzArtistRef;
  genres?: { data: { name: string }[] };
  error?: unknown;
};
export type DzTrack = {
  id: number;
  title: string;
  duration?: number;
  track_position?: number;
  disk_number?: number;
  artist: DzArtistRef;
  album: { id: number; title: string; cover_medium?: string; cover_xl?: string };
};

// ---------------------------------------------------------------------------
// Results the app understands

export type AlbumHit = {
  id: string | null; // local id once in our catalog
  deezer_id: number;
  mbid: null;
  title: string;
  artist_credit: string;
  year: number | null;
  primary_type: 'album' | 'ep' | 'single';
  secondary_types: string[];
  cover_thumb_url: string | null;
  cover_url: string | null;
};
export type ArtistHit = { deezer_id: number; name: string; picture: string | null; fans: number };
export type TrackHit = {
  deezer_id: number;
  title: string;
  artist: string;
  duration: number | null;
  album: { deezer_id: number; title: string; cover_thumb_url: string | null };
};
export type TopHit = { kind: 'artist'; item: ArtistHit } | { kind: 'album'; item: AlbumHit } | { kind: 'track'; item: TrackHit };
export type SearchAll = { top: TopHit | null; artists: ArtistHit[]; albums: AlbumHit[]; tracks: TrackHit[] };

const yearOf = (d?: string) => (d && /^\d{4}/.test(d) && !d.startsWith('0000') ? Number(d.slice(0, 4)) : null);
const typeOf = (t?: string): AlbumHit['primary_type'] => (t === 'ep' ? 'ep' : t === 'single' ? 'single' : 'album');

export function toAlbumHit(a: DzAlbum, artistName?: string): AlbumHit {
  return {
    id: null,
    deezer_id: a.id,
    mbid: null,
    title: a.title,
    artist_credit: a.artist?.name ?? artistName ?? '',
    year: yearOf(a.release_date),
    primary_type: typeOf(a.record_type),
    secondary_types: a.record_type === 'compile' ? ['Compilation'] : [],
    cover_thumb_url: a.cover_medium ?? null,
    cover_url: a.cover_xl ?? null,
  };
}

export const toArtistHit = (a: DzArtist): ArtistHit => ({ deezer_id: a.id, name: a.name, picture: a.picture_medium ?? null, fans: a.nb_fan ?? 0 });

export const toTrackHit = (t: DzTrack): TrackHit => ({
  deezer_id: t.id,
  title: t.title,
  artist: t.artist?.name ?? '',
  duration: t.duration ?? null,
  album: { deezer_id: t.album.id, title: t.album.title, cover_thumb_url: t.album.cover_medium ?? null },
});

/** Same album under several editions (explicit/clean, deluxe…): keep the first (most popular). */
export function dedupeAlbums<T extends { title: string; artist_credit: string }>(list: T[]): T[] {
  const seen = new Set<string>();
  return list.filter((a) => {
    const key = `${coreTitle(a.title)}|${normalize(a.artist_credit)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Spotify-style "mejor resultado": the artist when the query names them,
 * otherwise the album, otherwise the song.
 */
export function pickTop(q: string, artists: ArtistHit[], albums: AlbumHit[], tracks: TrackHit[]): TopHit | null {
  const nq = normalize(q);
  const a = artists[0];
  const al = albums.find((x) => coreTitle(x.title) === coreTitle(q) || nq.startsWith(coreTitle(x.title)));
  if (a) {
    const name = normalize(a.name);
    const names = name === nq || name.startsWith(nq) || (nq.startsWith(name) && name.length >= 3) || nq.includes(name);
    // A namesake band with a handful of fans must not beat the famous album ("Kind of Blue").
    if (names && (a.fans >= 1000 || !al)) return { kind: 'artist', item: a };
  }
  if (al) return { kind: 'album', item: al };
  const tr = tracks.find((x) => normalize(x.title) === nq);
  if (tr) return { kind: 'track', item: tr };
  if (a && a.fans > 50000) return { kind: 'artist', item: a };
  if (albums[0]) return { kind: 'album', item: albums[0] };
  return tracks[0] ? { kind: 'track', item: tracks[0] } : null;
}

export async function searchAll(http: Http, q: string): Promise<SearchAll> {
  const enc = encodeURIComponent(q);
  const [ar, al, tr] = await Promise.all([
    getJson<{ data?: DzArtist[] }>(http, `${DZ}/search/artist?q=${enc}&limit=8`).catch(() => ({ data: [] })),
    getJson<{ data?: DzAlbum[] }>(http, `${DZ}/search/album?q=${enc}&limit=25`).catch(() => ({ data: [] })),
    getJson<{ data?: DzTrack[] }>(http, `${DZ}/search/track?q=${enc}&limit=15`).catch(() => ({ data: [] })),
  ]);
  // Namesakes with almost no listeners only add noise.
  const artists = (ar.data ?? []).map(toArtistHit).filter((a, i) => i === 0 || a.fans >= 50);
  const albumsAll = dedupeAlbums((al.data ?? []).map((a) => toAlbumHit(a)));
  // Full albums and EPs first, singles after (album-first app).
  const albums = [...albumsAll.filter((a) => a.primary_type !== 'single'), ...albumsAll.filter((a) => a.primary_type === 'single')];
  const tracks = (tr.data ?? []).map(toTrackHit);
  return { top: pickTop(q, artists, albums, tracks), artists, albums, tracks };
}

// ---------------------------------------------------------------------------
// Artist page

const NOISE = /\b(instrumentals?|karaoke|a ?cappella|remix(es)? bundle|commentary|8-bit|lullaby)\b/i;

export type DzArtistPage = {
  artist: { deezer_id: number; name: string; picture: string | null; fans: number; nb_album: number };
  albums: AlbumHit[];
  eps: AlbumHit[];
  singles: AlbumHit[];
};

export function splitArtistAlbums(artistName: string, list: DzAlbum[]) {
  const hits = dedupeAlbums(
    list
      .filter((a) => !NOISE.test(a.title))
      .sort((x, y) => (y.release_date ?? '').localeCompare(x.release_date ?? '')) // newest first, like Spotify
      .map((a) => toAlbumHit(a, artistName)),
  );
  return {
    albums: hits.filter((h) => h.primary_type === 'album' && !h.secondary_types.length),
    eps: hits.filter((h) => h.primary_type === 'ep'),
    singles: hits.filter((h) => h.primary_type === 'single').slice(0, 20),
  };
}

export async function artistPageDeezer(http: Http, id: number): Promise<DzArtistPage> {
  const [a, list] = await Promise.all([
    getJson<DzArtist & { error?: unknown }>(http, `${DZ}/artist/${id}`),
    getJson<{ data?: DzAlbum[] }>(http, `${DZ}/artist/${id}/albums?limit=100`),
  ]);
  if (a.error) throw new Error('artist not found');
  return {
    artist: { deezer_id: a.id, name: a.name, picture: a.picture_xl ?? a.picture_medium ?? null, fans: a.nb_fan ?? 0, nb_album: a.nb_album ?? 0 },
    ...splitArtistAlbums(a.name, list.data ?? []),
  };
}

// ---------------------------------------------------------------------------
// Full album (for an instant import)

export type DzAlbumImport = {
  deezer_id: number;
  title: string;
  artist: { deezer_id: number; name: string; picture: string | null };
  primary_type: 'album' | 'ep' | 'single';
  secondary_types: string[];
  release_date: string | null;
  cover_url: string | null;
  cover_thumb_url: string | null;
  genres: string[];
  tracklist: Track[];
  upc: string | null;
  link: string;
};

export async function albumFromDeezer(http: Http, id: number): Promise<DzAlbumImport> {
  const [a, tracks] = await Promise.all([
    getJson<DzAlbum>(http, `${DZ}/album/${id}`),
    getJson<{ data?: DzTrack[] }>(http, `${DZ}/album/${id}/tracks?limit=200`).catch(() => ({ data: [] })),
  ]);
  if (a.error || !a.title) throw new Error('album not found on Deezer');
  const rd = a.release_date && !a.release_date.startsWith('0000') ? a.release_date : null;
  return {
    deezer_id: a.id,
    title: a.title,
    artist: { deezer_id: a.artist?.id ?? 0, name: a.artist?.name ?? '', picture: a.artist?.picture_xl ?? null },
    primary_type: typeOf(a.record_type),
    secondary_types: a.record_type === 'compile' ? ['Compilation'] : [],
    release_date: rd,
    cover_url: a.cover_xl ?? null,
    cover_thumb_url: a.cover_medium ?? null,
    genres: (a.genres?.data ?? []).map((g) => g.name.toLowerCase()),
    tracklist: (tracks.data ?? []).map((t, i) => ({
      disc: t.disk_number ?? 1,
      pos: t.track_position ?? i + 1,
      number: String(t.track_position ?? i + 1),
      title: t.title,
      length_ms: t.duration ? t.duration * 1000 : null,
    })),
    upc: a.upc ?? null,
    link: a.link ?? `https://www.deezer.com/album/${a.id}`,
  };
}

export async function deezerAlbumByUpc(http: Http, upc: string): Promise<number | null> {
  const a = await getJson<DzAlbum>(http, `${DZ}/album/upc:${upc}`).catch(() => null);
  return a && !a.error && a.id ? a.id : null;
}

// ---------------------------------------------------------------------------
// Home: building blocks for personalized rows

export async function chartAlbums(http: Http, genreId: number, limit = 12): Promise<AlbumHit[]> {
  const d = await getJson<{ data?: DzAlbum[] }>(http, `${DZ}/chart/${genreId}/albums?limit=${limit}`).catch(() => ({ data: [] }));
  return dedupeAlbums((d.data ?? []).map((a) => toAlbumHit(a)));
}

export async function relatedArtists(http: Http, id: number, limit = 6): Promise<ArtistHit[]> {
  const d = await getJson<{ data?: DzArtist[] }>(http, `${DZ}/artist/${id}/related?limit=${limit}`).catch(() => ({ data: [] }));
  return (d.data ?? []).map(toArtistHit);
}

/** An artist's newest albums/EPs (no singles, no instrumental versions). */
export async function newestAlbums(http: Http, id: number, name: string, n = 2): Promise<AlbumHit[]> {
  const d = await getJson<{ data?: DzAlbum[] }>(http, `${DZ}/artist/${id}/albums?limit=25`).catch(() => ({ data: [] }));
  const { albums, eps } = splitArtistAlbums(name, d.data ?? []);
  return [...albums, ...eps].sort((a, b) => (b.year ?? 0) - (a.year ?? 0)).slice(0, n);
}

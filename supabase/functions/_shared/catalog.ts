// Gatefold · catalog logic shared by the Edge Functions.
//
// Pure TypeScript (no Deno/Node APIs besides fetch) so it runs in Supabase
// Edge Functions (Deno) and in local tests (Node with --experimental-strip-types).
//
// Sources:
//   MusicBrainz       search, album (release group), tracklist, barcode, some links
//   Cover Art Archive cover images
//   Apple iTunes API  Apple Music link (+ cover fallback)
//   Deezer API        Deezer link (+ cover fallback)
// Spotify, YouTube Music, Tidal and Amazon Music have no free public lookup
// (song.link's public API was retired), so they get a search link unless
// MusicBrainz already lists the exact album.

export type Http = (url: string, init?: RequestInit) => Promise<Response>;

export const PLATFORMS = ['spotify', 'apple_music', 'youtube_music', 'deezer', 'tidal', 'amazon_music'] as const;
export type Platform = (typeof PLATFORMS)[number];

export type LinkSource = 'musicbrainz' | 'deezer_api' | 'itunes_api' | 'search';
export type ResolvedLink = { url: string; source: LinkSource; external_id?: string | null; is_search_fallback: boolean };

export const USER_AGENT = 'Gatefold/0.1 ( https://github.com/emma7993/Gatefold )';
const MB = 'https://musicbrainz.org/ws/2';
const CAA = 'https://coverartarchive.org';

// ---------------------------------------------------------------------------
// Text helpers

export function normalize(s: string | null | undefined): string {
  return (s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Title without edition noise: "(Deluxe Edition)", "[Remastered]", " - EP"… */
export function coreTitle(s: string): string {
  return normalize(s.replace(/\s*[([][^)\]]*[)\]]/g, ' ').replace(/\s+-\s+(single|ep)$/i, ''));
}

type ArtistCredit = { name: string; joinphrase?: string; artist?: { id: string; name: string; 'sort-name'?: string; disambiguation?: string } };

export function artistCreditText(credit: ArtistCredit[] | undefined): string {
  return (credit ?? []).map((c) => c.name + (c.joinphrase ?? '')).join('').trim();
}

/** Lucene-safe user query for MusicBrainz. */
export function escapeLucene(q: string): string {
  return q.replace(/[+\-&|!(){}[\]^"~*?:\\/]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function parseMbDate(d: string | undefined | null): { date: string | null; precision: 'year' | 'month' | 'day' | null } {
  if (!d) return { date: null, precision: null };
  if (/^\d{4}-\d{2}-\d{2}$/.test(d)) return { date: d, precision: 'day' };
  if (/^\d{4}-\d{2}$/.test(d)) return { date: `${d}-01`, precision: 'month' };
  if (/^\d{4}$/.test(d)) return { date: `${d}-01-01`, precision: 'year' };
  return { date: null, precision: null };
}

// ---------------------------------------------------------------------------
// HTTP with MusicBrainz etiquette (identifying User-Agent, retry on 503)

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function getJson<T>(http: Http, url: string, opts: { retries?: number; headers?: Record<string, string> } = {}): Promise<T> {
  const retries = opts.retries ?? 0;
  for (let attempt = 0; ; attempt++) {
    const res = await http(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', ...(opts.headers ?? {}) },
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) return (await res.json()) as T;
    if ((res.status === 503 || res.status === 429) && attempt < retries) {
      await res.body?.cancel();
      await sleep(1200 * (attempt + 1));
      continue;
    }
    throw new Error(`HTTP ${res.status} for ${url.split('?')[0]}`);
  }
}

const mbGet = <T>(http: Http, path: string) => getJson<T>(http, `${MB}${path}${path.includes('?') ? '&' : '?'}fmt=json`, { retries: 3 });

// ---------------------------------------------------------------------------
// Search

export type MbReleaseGroup = {
  id: string;
  title: string;
  score?: number;
  count?: number;
  'primary-type'?: string;
  'secondary-types'?: string[];
  'first-release-date'?: string;
  'artist-credit'?: ArtistCredit[];
};

export type SearchResult = {
  mbid: string;
  title: string;
  artist_credit: string;
  year: number | null;
  primary_type: string;
  secondary_types: string[];
  cover_thumb_url: string;
};

const NOISY_TYPES = ['Compilation', 'Live', 'Remix', 'DJ-mix', 'Mixtape/Street', 'Demo', 'Interview', 'Audiobook', 'Spokenword', 'Soundtrack'];

export function buildSearchQuery(q: string): string {
  const t = escapeLucene(q);
  return `(releasegroup:(${t})^3 OR artistname:(${t}) OR (${t})) AND (primarytype:album OR primarytype:ep)`;
}

/**
 * MusicBrainz relevance ignores popularity, so "kind of blue" ranks three
 * obscure namesakes above Miles Davis. Re-rank with:
 *   + log of the number of releases (popular albums have many editions)
 *   + exact title / exact artist matches
 *   - compilations, live albums and other noise
 */
export function rankReleaseGroups(q: string, groups: MbReleaseGroup[], limit = 15): MbReleaseGroup[] {
  const nq = normalize(q);
  return groups
    .map((rg) => {
      const title = normalize(rg.title);
      const artist = normalize(artistCreditText(rg['artist-credit']));
      let s = rg.score ?? 0;
      s += 12 * Math.log2(1 + (rg.count ?? 1));
      if (title === nq) s += 40;
      if (artist === nq) s += 90;
      if (nq === `${artist} ${title}` || nq === `${title} ${artist}`) s += 80;
      if ((rg['secondary-types'] ?? []).some((t) => NOISY_TYPES.includes(t))) s -= 25;
      if (rg['primary-type'] === 'EP') s -= 5;
      return { rg, s };
    })
    .sort((a, b) => b.s - a.s)
    .slice(0, limit)
    .map((x) => x.rg);
}

export function toSearchResult(rg: MbReleaseGroup): SearchResult {
  const { date } = parseMbDate(rg['first-release-date']);
  return {
    mbid: rg.id,
    title: rg.title,
    artist_credit: artistCreditText(rg['artist-credit']),
    year: date ? Number(date.slice(0, 4)) : null,
    primary_type: (rg['primary-type'] ?? 'Album').toLowerCase(),
    secondary_types: rg['secondary-types'] ?? [],
    cover_thumb_url: `${CAA}/release-group/${rg.id}/front-250`,
  };
}

export async function searchAlbums(http: Http, q: string, limit = 15): Promise<SearchResult[]> {
  const data = await mbGet<{ 'release-groups': MbReleaseGroup[] }>(
    http,
    `/release-group?query=${encodeURIComponent(buildSearchQuery(q))}&limit=40`,
  );
  return rankReleaseGroups(q, data['release-groups'] ?? [], limit).map(toSearchResult);
}

// ---------------------------------------------------------------------------
// Album import

type MbRelation = { type: string; url?: { resource: string } };
type MbReleaseSummary = { id: string; status?: string; date?: string; country?: string; title: string };
type MbRgDetail = MbReleaseGroup & {
  releases?: MbReleaseSummary[];
  relations?: MbRelation[];
  genres?: { name: string; count?: number }[];
};
type MbTrack = { number: string; position: number; title: string; length?: number | null };
type MbMedium = { position: number; format?: string | null; tracks?: MbTrack[] };
type MbRelease = {
  id: string;
  title: string;
  date?: string;
  country?: string;
  barcode?: string | null;
  'label-info'?: { 'catalog-number'?: string | null; label?: { name: string } | null }[];
  media?: MbMedium[];
  relations?: MbRelation[];
};

const COUNTRY_PREFERENCE = ['XW', 'MX', 'US', 'GB', 'XE'];

/** Earliest official release; worldwide/Mexican/US editions win ties. */
export function rankReleases(releases: MbReleaseSummary[]): MbReleaseSummary[] {
  const official = releases.filter((r) => r.status === 'Official');
  const pool = official.length ? official : releases;
  const countryRank = (c?: string) => {
    const i = COUNTRY_PREFERENCE.indexOf(c ?? '');
    return i === -1 ? COUNTRY_PREFERENCE.length : i;
  };
  // "2015" means "sometime in 2015": it must not beat "2015-03-17".
  const sortKey = (d?: string) => (!d ? '9999' : d.length === 4 ? `${d}-12-31` : d.length === 7 ? `${d}-31` : d);
  return [...pool].sort((a, b) => {
    const da = sortKey(a.date);
    const db = sortKey(b.date);
    if (da !== db) return da < db ? -1 : 1;
    return countryRank(a.country) - countryRank(b.country) || a.id.localeCompare(b.id);
  });
}

export function mapFormat(format: string | null | undefined): 'vinyl' | 'cd' | 'cassette' | 'digital' | 'other' {
  const f = (format ?? '').toLowerCase();
  if (f.includes('vinyl') || /^\d+"/.test(f)) return 'vinyl';
  if (f.includes('cd')) return 'cd';
  if (f.includes('cassette')) return 'cassette';
  if (f.includes('digital')) return 'digital';
  return 'other';
}

export type Track = { disc: number; pos: number; number: string; title: string; length_ms: number | null };

export function tracklistOf(release: MbRelease): Track[] {
  return (release.media ?? []).flatMap((m) =>
    (m.tracks ?? []).map((t) => ({
      disc: m.position,
      pos: t.position,
      number: t.number,
      title: t.title,
      length_ms: typeof t.length === 'number' ? t.length : null,
    })),
  );
}

export function detectPlatform(url: string): Platform | null {
  let host: string;
  try {
    host = new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
  if (host === 'open.spotify.com') return 'spotify';
  if (host === 'music.apple.com' || host === 'itunes.apple.com') return 'apple_music';
  if (host === 'music.youtube.com') return 'youtube_music';
  if (host === 'deezer.com') return 'deezer';
  if (host === 'tidal.com' || host === 'listen.tidal.com') return 'tidal';
  if (host.startsWith('music.amazon.')) return 'amazon_music';
  return null;
}

export function searchUrl(platform: Platform, artist: string, title: string): string {
  const q = encodeURIComponent(`${artist} ${title}`.trim());
  switch (platform) {
    case 'spotify':
      return `https://open.spotify.com/search/${q}`;
    case 'apple_music':
      return `https://music.apple.com/mx/search?term=${q}`;
    case 'youtube_music':
      return `https://music.youtube.com/search?q=${q}`;
    case 'deezer':
      return `https://www.deezer.com/search/${q}/album`;
    case 'tidal':
      return `https://tidal.com/search?q=${q}`;
    case 'amazon_music':
      return `https://music.amazon.com.mx/search/${q}`;
  }
}

type Candidate = { title: string; artist: string; url: string; id?: string | null; cover?: string | null; thumb?: string | null };

/**
 * Pick the store album that is really this album. The artist must match; the
 * title scores 4 if identical, 3 if identical once edition noise is removed
 * ("Hasta la Raíz (Edición Especial)"), 2 if one starts with the other.
 */
export function bestMatch(candidates: Candidate[], title: string, artist: string): Candidate | null {
  const t = coreTitle(title);
  const a = normalize(artist);
  let best: { c: Candidate; s: number } | null = null;
  for (const c of candidates) {
    const ca = normalize(c.artist);
    if (!ca || !(ca === a || ca.includes(a) || a.includes(ca))) continue;
    const ct = coreTitle(c.title);
    const s = normalize(c.title) === normalize(title) ? 4 : ct === t ? 3 : ct.startsWith(t) || t.startsWith(ct) ? 2 : 0;
    if (s >= 2 && (!best || s > best.s)) best = { c, s };
  }
  return best?.c ?? null;
}

type ItunesResult = { collectionName: string; artistName: string; collectionViewUrl: string; collectionId: number; artworkUrl100?: string };
type DeezerAlbum = { id: number; title: string; link: string; artist: { name: string }; cover_xl?: string; cover_medium?: string; error?: unknown };

async function appleMatch(http: Http, title: string, artist: string, barcode: string | null): Promise<Candidate | null> {
  const toCandidate = (r: ItunesResult): Candidate => ({
    title: r.collectionName,
    artist: r.artistName,
    url: r.collectionViewUrl.replace(/\?.*$/, ''),
    id: String(r.collectionId),
    cover: r.artworkUrl100?.replace('100x100bb', '600x600bb') ?? null,
  });
  const term = encodeURIComponent(`${artist} ${title}`);
  const search = await getJson<{ results: ItunesResult[] }>(http, `https://itunes.apple.com/search?term=${term}&entity=album&limit=10&country=MX`);
  const hit = bestMatch(search.results.filter((r) => r.collectionViewUrl).map(toCandidate), title, artist);
  if (hit || !barcode) return hit;
  const byUpc = await getJson<{ results: ItunesResult[] }>(http, `https://itunes.apple.com/lookup?upc=${barcode}&entity=album&country=MX`);
  return bestMatch(byUpc.results.filter((r) => r.collectionViewUrl).map(toCandidate), title, artist);
}

async function deezerMatch(http: Http, title: string, artist: string, barcode: string | null): Promise<Candidate | null> {
  const toCandidate = (d: DeezerAlbum): Candidate => ({ title: d.title, artist: d.artist?.name ?? '', url: d.link, id: String(d.id), cover: d.cover_xl ?? null, thumb: d.cover_medium ?? null });
  if (barcode) {
    const byUpc = await getJson<DeezerAlbum>(http, `https://api.deezer.com/album/upc:${barcode}`);
    if (!byUpc.error && byUpc.link) {
      const hit = bestMatch([toCandidate(byUpc)], title, artist);
      if (hit) return hit;
    }
  }
  const q = encodeURIComponent(`artist:"${artist}" album:"${title}"`);
  const search = await getJson<{ data?: DeezerAlbum[] }>(http, `https://api.deezer.com/search/album?q=${q}&limit=10`);
  return bestMatch((search.data ?? []).map(toCandidate), title, artist);
}

export type LinkResolution = { links: Record<Platform, ResolvedLink>; coverFallback: string | null; coverThumb: string | null };

export async function resolveLinks(
  http: Http,
  input: { title: string; artist: string; barcode: string | null; relationUrls: string[] },
): Promise<LinkResolution> {
  const found: Partial<Record<Platform, ResolvedLink>> = {};
  for (const url of input.relationUrls) {
    const p = detectPlatform(url);
    if (p && !found[p]) found[p] = { url, source: 'musicbrainz', is_search_fallback: false };
  }

  const [apple, deezer] = await Promise.all([
    found.apple_music ? null : appleMatch(http, input.title, input.artist, input.barcode).catch(() => null),
    found.deezer ? null : deezerMatch(http, input.title, input.artist, input.barcode).catch(() => null),
  ]);
  if (apple) found.apple_music = { url: apple.url, source: 'itunes_api', external_id: apple.id, is_search_fallback: false };
  if (deezer) found.deezer = { url: deezer.url, source: 'deezer_api', external_id: deezer.id, is_search_fallback: false };

  const links = {} as Record<Platform, ResolvedLink>;
  for (const p of PLATFORMS) {
    links[p] = found[p] ?? { url: searchUrl(p, input.artist, input.title), source: 'search', is_search_fallback: true };
  }
  return { links, coverFallback: deezer?.cover ?? apple?.cover ?? null, coverThumb: deezer?.thumb ?? apple?.cover ?? null };
}

export type AlbumImport = {
  album: {
    mbid: string;
    discogs_master_id: number | null;
    title: string;
    artist_credit: string;
    primary_type: 'album' | 'ep' | 'single' | 'broadcast' | 'other';
    secondary_types: string[];
    release_date: string | null;
    release_date_precision: 'year' | 'month' | 'day' | null;
    cover_url: string | null;
    cover_thumb_url: string | null;
    genres: string[];
    tracklist: Track[];
  };
  artists: { mbid: string; name: string; sort_name: string | null; disambiguation: string | null; position: number; join_phrase: string }[];
  release: {
    mbid: string;
    title: string;
    format: 'vinyl' | 'cd' | 'cassette' | 'digital' | 'other';
    format_detail: string | null;
    country: string | null;
    label: string | null;
    catalog_number: string | null;
    barcode: string | null;
    release_date: string | null;
  } | null;
  links: Record<Platform, ResolvedLink>;
};

async function coverExists(http: Http, url: string): Promise<boolean> {
  try {
    const res = await http(url, { method: 'HEAD', redirect: 'manual', headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(6000) });
    return res.status === 200 || res.status === 307 || res.status === 302;
  } catch {
    return false;
  }
}

export async function importAlbum(http: Http, mbid: string): Promise<AlbumImport> {
  const rg = await mbGet<MbRgDetail>(http, `/release-group/${mbid}?inc=artist-credits+releases+url-rels+genres`);
  const ranked = rankReleases(rg.releases ?? []);

  // Canonical edition for the tracklist; look one more up if it lacks a barcode.
  let canonical: MbRelease | null = null;
  let barcode: string | null = null;
  const extraLinks: string[] = [];
  for (const summary of ranked.slice(0, 2)) {
    await sleep(canonical ? 1100 : 0); // MusicBrainz: ~1 request per second
    const rel = await mbGet<MbRelease>(http, `/release/${summary.id}?inc=recordings+url-rels+labels`);
    canonical ??= rel;
    for (const r of rel.relations ?? []) if (r.url?.resource) extraLinks.push(r.url.resource);
    if (rel.barcode) {
      barcode = rel.barcode;
      break;
    }
  }

  const artist = artistCreditText(rg['artist-credit']);
  const { date, precision } = parseMbDate(rg['first-release-date']);
  const relationUrls = [...(rg.relations ?? []).map((r) => r.url?.resource ?? ''), ...extraLinks].filter(Boolean);
  const discogsMaster = relationUrls.map((u) => u.match(/discogs\.com\/master\/(\d+)/)?.[1]).find(Boolean);

  const [hasCover, linkRes] = await Promise.all([
    coverExists(http, `${CAA}/release-group/${mbid}/front-250`),
    resolveLinks(http, { title: rg.title, artist, barcode, relationUrls }),
  ]);

  const primary = (rg['primary-type'] ?? 'Album').toLowerCase();
  const media = canonical?.media ?? [];
  const firstLabel = canonical?.['label-info']?.[0];

  return {
    album: {
      mbid,
      discogs_master_id: discogsMaster ? Number(discogsMaster) : null,
      title: rg.title,
      artist_credit: artist,
      primary_type: (['album', 'ep', 'single', 'broadcast'].includes(primary) ? primary : 'other') as AlbumImport['album']['primary_type'],
      secondary_types: rg['secondary-types'] ?? [],
      release_date: date,
      release_date_precision: precision,
      // Deezer/Apple CDN covers load much faster than Cover Art Archive (which
      // redirects to archive.org), so they win when the store album matched.
      cover_url: linkRes.coverFallback ?? (hasCover ? `${CAA}/release-group/${mbid}/front-500` : null),
      cover_thumb_url: linkRes.coverThumb ?? linkRes.coverFallback ?? (hasCover ? `${CAA}/release-group/${mbid}/front-250` : null),
      genres: [...(rg.genres ?? [])].sort((a, b) => (b.count ?? 0) - (a.count ?? 0)).slice(0, 6).map((g) => g.name),
      tracklist: canonical ? tracklistOf(canonical) : [],
    },
    artists: (rg['artist-credit'] ?? [])
      .filter((c) => c.artist?.id)
      .map((c, i) => ({
        mbid: c.artist!.id,
        name: c.artist!.name,
        sort_name: c.artist!['sort-name'] ?? null,
        disambiguation: c.artist!.disambiguation || null,
        position: i,
        join_phrase: c.joinphrase ?? '',
      })),
    release: canonical
      ? {
          mbid: canonical.id,
          title: canonical.title,
          format: mapFormat(media[0]?.format),
          format_detail: media.length ? media.map((m) => m.format ?? '?').join(' + ') : null,
          country: canonical.country ?? null,
          label: firstLabel?.label?.name ?? null,
          catalog_number: firstLabel?.['catalog-number'] ?? null,
          barcode: canonical.barcode || null, // only this edition's own barcode
          release_date: parseMbDate(canonical.date).date,
        }
      : null,
    links: linkRes.links,
  };
}

// ---------------------------------------------------------------------------
// Artists

type MbArtist = {
  id: string;
  name: string;
  'sort-name'?: string;
  disambiguation?: string;
  type?: string | null;
  country?: string | null;
  score?: number;
  tags?: { name: string; count: number }[];
  genres?: { name: string; count?: number }[];
  area?: { name: string } | null;
  'life-span'?: { begin?: string | null; end?: string | null; ended?: boolean | null };
  relations?: MbRelation[];
};

export type ArtistResult = {
  mbid: string;
  name: string;
  disambiguation: string | null;
  type: string | null;
  country: string | null;
  begin_year: number | null;
};

const year = (d?: string | null) => (d && /^\d{4}/.test(d) ? Number(d.slice(0, 4)) : null);

/** Score + exact name + popularity (MusicBrainz tag count: Radiohead 42, namesakes 0). */
export function rankArtists(q: string, artists: MbArtist[], limit = 12): MbArtist[] {
  const nq = normalize(q);
  return artists
    .filter((a) => !/special purpose/i.test(a.disambiguation ?? '')) // "[no artist]", "[unknown]"…
    .map((a) => {
      let s = a.score ?? 0;
      if (normalize(a.name) === nq) s += 30;
      s += 8 * Math.log2(1 + (a.tags?.length ?? 0));
      if (!a.type) s -= 10; // unidentified credits ("credited for…")
      return { a, s };
    })
    .sort((x, y) => y.s - x.s)
    .slice(0, limit)
    .map((x) => x.a);
}

export function toArtistResult(a: MbArtist): ArtistResult {
  return {
    mbid: a.id,
    name: a.name,
    disambiguation: a.disambiguation || null,
    type: a.type ?? null,
    country: a.country ?? null,
    begin_year: year(a['life-span']?.begin),
  };
}

export async function searchArtists(http: Http, q: string, limit = 12): Promise<ArtistResult[]> {
  const data = await mbGet<{ artists: MbArtist[] }>(http, `/artist?query=${encodeURIComponent(escapeLucene(q))}&limit=25`);
  return rankArtists(q, data.artists ?? [], limit).map(toArtistResult);
}

export type DiscographyItem = SearchResult & { release_count: number };
export type ArtistPage = {
  artist: ArtistResult & { genres: string[]; area: string | null; end_year: number | null };
  albums: DiscographyItem[];
  eps: DiscographyItem[];
};

const EXCLUDED_SECONDARY = ['compilation', 'live', 'demo', 'interview', 'remix', 'dj-mix', 'mixtape*', 'audiobook', 'spokenword'];

export function discographyQuery(artistMbid: string): string {
  return `arid:${artistMbid} AND (primarytype:album OR primarytype:ep) AND ${EXCLUDED_SECONDARY.map((t) => `NOT secondarytype:${t}`).join(' AND ')}`;
}

/**
 * Studio albums and EPs, oldest first. Promo one-offs (a single release) are
 * dropped when the artist has a real catalog (3+ albums with several editions).
 */
export function splitDiscography(groups: MbReleaseGroup[]): { albums: DiscographyItem[]; eps: DiscographyItem[] } {
  const items = groups
    .filter((rg) => !(rg['secondary-types'] ?? []).length)
    .map((rg) => ({ ...toSearchResult(rg), release_count: rg.count ?? 1 }))
    .sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999) || a.title.localeCompare(b.title));
  const prune = (list: DiscographyItem[]) => (list.filter((i) => i.release_count >= 2).length >= 3 ? list.filter((i) => i.release_count >= 2) : list);
  return {
    albums: prune(items.filter((i) => i.primary_type === 'album')),
    eps: prune(items.filter((i) => i.primary_type === 'ep')),
  };
}

export async function artistPage(http: Http, mbid: string): Promise<ArtistPage> {
  const a = await mbGet<MbArtist>(http, `/artist/${mbid}?inc=genres`);
  await sleep(1100);
  const disc = await mbGet<{ 'release-groups': MbReleaseGroup[] }>(
    http,
    `/release-group?query=${encodeURIComponent(discographyQuery(mbid))}&limit=100`,
  );
  return {
    artist: {
      ...toArtistResult(a),
      genres: [...(a.genres ?? [])].sort((x, y) => (y.count ?? 0) - (x.count ?? 0)).slice(0, 5).map((g) => g.name),
      area: a.area?.name ?? null,
      end_year: year(a['life-span']?.end),
    },
    ...splitDiscography(disc['release-groups'] ?? []),
  };
}

// ---------------------------------------------------------------------------
// Barcodes (EAN-13 / UPC-A / EAN-8 on CDs, records and tapes)

/** "0888750733320" and "888750733320" are the same product (EAN-13 vs UPC-A). */
export function barcodeVariants(raw: string): string[] {
  const code = raw.replace(/\D/g, '');
  if (code.length < 8 || code.length > 14) return [];
  const out = [code];
  if (code.length === 13 && code.startsWith('0')) out.push(code.slice(1));
  if (code.length === 12) out.push(`0${code}`);
  return out;
}

type MbReleaseHit = MbRelease & { status?: string; 'release-group': { id: string; title: string } };

export type ScannedEdition = {
  rgMbid: string;
  release: AlbumImport['release'] | null; // the exact edition, when MusicBrainz knows the barcode
};

/** The exact edition (format, country, label) MusicBrainz knows for a barcode. */
export async function mbReleaseByBarcode(http: Http, raw: string): Promise<ScannedEdition | null> {
  for (const code of barcodeVariants(raw)) {
    const data = await mbGet<{ releases?: MbReleaseHit[] }>(http, `/release?query=${encodeURIComponent(`barcode:${code}`)}&limit=5`);
    const hits = (data.releases ?? []).filter((r) => r['release-group']?.id);
    if (hits.length) {
      const r = hits.find((h) => h.status === 'Official') ?? hits[0];
      const media = r.media ?? [];
      const label = r['label-info']?.[0];
      return {
        rgMbid: r['release-group'].id,
        release: {
          mbid: r.id,
          title: r.title,
          format: mapFormat(media[0]?.format),
          format_detail: media.length ? media.map((m) => m.format ?? '?').join(' + ') : null,
          country: r.country ?? null,
          label: label?.label?.name ?? null,
          catalog_number: label?.['catalog-number'] ?? null,
          barcode: r.barcode || code,
          release_date: parseMbDate(r.date).date,
        },
      };
    }
    await sleep(1100);
  }
  return null;
}

export async function lookupBarcode(http: Http, raw: string): Promise<ScannedEdition | null> {
  const variants = barcodeVariants(raw);
  if (!variants.length) return null;

  const exact = await mbReleaseByBarcode(http, raw);
  if (exact) return exact;

  // Not in MusicBrainz: ask the stores what the product is, then find the album.
  let found: { title: string; artist: string } | null = null;
  for (const code of variants) {
    const dz = await getJson<DeezerAlbum>(http, `https://api.deezer.com/album/upc:${code}`).catch(() => null);
    if (dz && !dz.error && dz.title) {
      found = { title: dz.title, artist: dz.artist?.name ?? '' };
      break;
    }
    const it = await getJson<{ results: ItunesResult[] }>(http, `https://itunes.apple.com/lookup?upc=${code}&entity=album`).catch(() => null);
    const hit = it?.results?.find((r) => r.collectionName);
    if (hit) {
      found = { title: hit.collectionName, artist: hit.artistName };
      break;
    }
  }
  if (!found) return null;
  const results = await searchAlbums(http, `${found.artist} ${coreTitle(found.title)}`, 10);
  const match = bestMatch(results.map((r) => ({ title: r.title, artist: r.artist_credit, url: r.mbid, id: r.mbid })), found.title, found.artist);
  return match?.id ? { rgMbid: match.id, release: null } : null;
}

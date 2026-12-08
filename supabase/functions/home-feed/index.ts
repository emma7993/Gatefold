// Personalized home.
//   for_you      "Recomendados para ti": artist graph from what the person likes
//                (favourite artists & albums, ≥4★, "Más como este", collections),
//                minus what they dislike (≤2★, "No me interesa").
//   artists_new  newest from favourite artists
//   genre        most played in their genres (noise filtered)
//   charts       global most played
//   recent       their own recently added records
// Cached per person; the cache key changes whenever their signals change.
import { chartAlbums, dedupeAlbums, newestAlbums, recommendFromArtists, type AlbumHit, type Seed } from '../_shared/deezer.ts';
import { adminClient, cors, json } from '../_shared/http.ts';
import { limitByIp } from '../_shared/limits.ts';

type Section = { key: 'for_you' | 'artists_new' | 'genre' | 'charts' | 'recent'; label?: string; albums: (AlbumHit & { id?: string | null; because?: string })[] };
type Taste = { genres: { id: number; name: string }[]; artists: { deezer_id: number; name: string }[]; album_ids: string[]; updated_at: string };
type MyAlbum = { id: string; deezer_id: number | null; title: string; artist_credit: string; release_date: string | null; primary_type: string; cover_thumb_url: string | null; cover_url: string | null };
type AlbumArtists = { id: string; deezer_id: number | null; album_artists: { artist: { deezer_id: number | null; name: string } | null }[] };

const NOISY = /\b(best of|greatest hits|grandes [eé]xitos|hits|essentials?|karaoke|instrumentals?|lullaby|8-bit)\b/i;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const db = adminClient();
  const limited = await limitByIp(db, req, 'home', 60);
  if (limited) return limited;

  const jwt = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') ?? '';
  const { data: auth } = jwt.split('.').length === 3 ? await db.auth.getUser(jwt) : { data: { user: null } };
  const uid = auth.user?.id ?? null;

  // Everything that tells us about this person's taste.
  const [{ data: taste }, mine, { data: ratings }, { data: feedback }] = uid
    ? await Promise.all([
        db.from('user_taste').select('genres, artists, album_ids, updated_at').eq('user_id', uid).maybeSingle<Taste>(),
        db
          .from('collection_albums')
          .select('created_at, collections!inner(owner_id), album:albums(id, deezer_id, title, artist_credit, release_date, primary_type, cover_thumb_url, cover_url)')
          .eq('collections.owner_id', uid)
          .order('created_at', { ascending: false })
          .limit(60),
        db.from('ratings').select('album_id, value, updated_at').eq('user_id', uid).order('updated_at', { ascending: false }).limit(200),
        db.from('rec_feedback').select('deezer_album_id, deezer_artist_id, kind, created_at').eq('user_id', uid).order('created_at', { ascending: false }).limit(300),
      ])
    : [{ data: null }, { data: [] }, { data: [] }, { data: [] }];

  const mineRows = (mine.data ?? []) as unknown as { created_at: string; album: MyAlbum | null }[];
  const myAlbums = dedupeById(mineRows.map((r) => r.album).filter(Boolean) as MyAlbum[]);

  const version = [
    taste?.updated_at ?? '',
    mineRows[0]?.created_at ?? '',
    ratings?.[0]?.updated_at ?? '',
    feedback?.[0]?.created_at ?? '',
    ratings?.length ?? 0,
    feedback?.length ?? 0,
  ].join('|');
  const bucket = Math.floor(Date.now() / (6 * 3600_000));
  const key = `home:${uid ?? 'anon'}:${bucket}:${hash(version)}`;
  const { data: cached } = await db.from('catalog_search_cache').select('results').eq('q', key).maybeSingle();

  let sections: Section[] | null = cached?.results ?? null;
  if (!sections) {
    // Artists behind favourite albums, high/low ratings and collections.
    const favIds = taste?.album_ids ?? [];
    const liked = (ratings ?? []).filter((r) => r.value >= 8).map((r) => r.album_id);
    const disliked = (ratings ?? []).filter((r) => r.value <= 4).map((r) => r.album_id);
    const collected = myAlbums.map((a) => a.id);
    const albumIds = [...new Set([...favIds, ...liked, ...disliked, ...collected])];
    const { data: withArtists } = albumIds.length
      ? await db.from('albums').select('id, deezer_id, album_artists(artist:artists(deezer_id, name))').in('id', albumIds)
      : { data: [] };
    const artistOf = new Map<string, { deezer_id: number; name: string }>();
    for (const a of (withArtists ?? []) as unknown as AlbumArtists[]) {
      const ar = a.album_artists.find((x) => x.artist?.deezer_id)?.artist;
      if (ar?.deezer_id) artistOf.set(a.id, { deezer_id: ar.deezer_id, name: ar.name });
    }

    const seeds = new Map<number, Seed>();
    const addSeed = (id: number | null | undefined, name: string, w: number) => {
      if (!id) return;
      const cur = seeds.get(id);
      seeds.set(id, { deezer_id: id, name: cur?.name ?? name, weight: (cur?.weight ?? 0) + w });
    };
    for (const a of taste?.artists ?? []) addSeed(a.deezer_id, a.name, 3);
    for (const id of favIds) addSeed(artistOf.get(id)?.deezer_id, artistOf.get(id)?.name ?? '', 2);
    for (const id of liked) addSeed(artistOf.get(id)?.deezer_id, artistOf.get(id)?.name ?? '', 2);
    for (const f of feedback ?? []) if (f.kind === 'more') addSeed(f.deezer_artist_id, '', 2.5);
    for (const id of collected) addSeed(artistOf.get(id)?.deezer_id, artistOf.get(id)?.name ?? '', 1);
    // A "Más como este" seed without a name borrows it from any other source.
    const named = [...seeds.values()].filter((s) => s.name);

    const negatives = new Set<number>([
      ...disliked.map((id) => artistOf.get(id)?.deezer_id).filter((x): x is number => Boolean(x)),
      ...(feedback ?? []).filter((f) => f.kind === 'less' && f.deezer_artist_id).map((f) => Number(f.deezer_artist_id)),
    ]);
    const skipAlbums = new Set<number>([
      ...myAlbums.map((a) => a.deezer_id).filter((x): x is number => Boolean(x)),
      ...(feedback ?? []).map((f) => Number(f.deezer_album_id)),
    ]);

    const favArtists = (taste?.artists ?? []).slice(0, 4);
    const genres = (taste?.genres ?? []).filter((g) => g.id).slice(0, 2);

    const [forYou, fromArtists, byGenre, charts] = await Promise.all([
      seeds.size ? recommendFromArtists(fetch, [...seeds.values()].map((s) => ({ ...s, name: s.name || named[0]?.name || '' })), negatives, skipAlbums, 16) : Promise.resolve([]),
      Promise.all(favArtists.map((a) => newestAlbums(fetch, a.deezer_id, a.name, 2))).then((l) => l.flat()),
      Promise.all(genres.map((g) => chartAlbums(fetch, g.id, 16).then((albums) => ({ g, albums })))),
      chartAlbums(fetch, 0, 16),
    ]);
    const clean = (list: AlbumHit[]) => dedupeAlbums(list).filter((a) => !NOISY.test(a.title) && !skipAlbums.has(a.deezer_id)).slice(0, 12);

    sections = [];
    if (forYou.length) sections.push({ key: 'for_you', albums: forYou });
    if (fromArtists.length) sections.push({ key: 'artists_new', albums: clean(fromArtists.sort((a, b) => (b.year ?? 0) - (a.year ?? 0))) });
    for (const { g, albums } of byGenre) {
      const list = clean(albums);
      if (list.length) sections.push({ key: 'genre', label: g.name, albums: list });
    }
    if (charts.length) sections.push({ key: 'charts', albums: clean(charts) });
    await db.from('catalog_search_cache').upsert({ q: key, results: sections, fetched_at: new Date().toISOString() });
  }

  // Local ids (instant open) + the person's own recently added records.
  const ids = [...new Set(sections.flatMap((s) => s.albums.map((a) => a.deezer_id)).filter(Boolean))];
  const { data: local } = ids.length ? await db.from('albums').select('id, deezer_id').in('deezer_id', ids) : { data: [] as { id: string; deezer_id: number }[] };
  const byDz = new Map((local ?? []).map((a) => [Number(a.deezer_id), a.id]));
  const out = sections.map((s) => ({ ...s, albums: s.albums.map((a) => ({ ...a, id: byDz.get(a.deezer_id) ?? null })) }));
  if (myAlbums.length) {
    out.push({
      key: 'recent',
      albums: myAlbums.slice(0, 12).map((a) => ({
        id: a.id, deezer_id: a.deezer_id ?? 0, mbid: null, title: a.title, artist_credit: a.artist_credit,
        year: a.release_date ? Number(String(a.release_date).slice(0, 4)) : null,
        primary_type: a.primary_type === 'ep' ? 'ep' : a.primary_type === 'single' ? 'single' : 'album',
        secondary_types: [], cover_thumb_url: a.cover_thumb_url, cover_url: a.cover_url,
      })),
    });
  }
  return json({ has_taste: Boolean(taste), sections: out });
});

function dedupeById(list: MyAlbum[]) {
  const seen = new Set<string>();
  return list.filter((a) => (seen.has(a.id) ? false : (seen.add(a.id), true)));
}

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

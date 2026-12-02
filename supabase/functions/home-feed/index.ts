// Personalized home: newest from your artists, artists like them, what's hot
// in your genres, global charts and what just arrived on Gatefold.
// Built from the person's questionnaire (user_taste); cached 6 h per person.
import { chartAlbums, dedupeAlbums, newestAlbums, relatedArtists, type AlbumHit } from '../_shared/deezer.ts';
import { adminClient, cors, json } from '../_shared/http.ts';

type Section = { key: 'artists_new' | 'related' | 'for_you' | 'genre' | 'charts' | 'recent'; label?: string; albums: (AlbumHit & { id: string | null })[] };
type Taste = { genres: { id: number; name: string }[]; artists: { deezer_id: number; name: string }[]; updated_at: string };

// Album genres (Deezer/MusicBrainz names, any language) → Deezer genre id + Spanish label.
const GENRE_IDS: [RegExp, number, string][] = [
  [/rap|hip ?hop/, 116, 'Rap/Hip Hop'], [/reggaet/, 122, 'Reggaeton'], [/r&b|rnb|rhythm/, 165, 'R&B'],
  [/soul|funk/, 169, 'Soul & Funk'], [/alternativ|indie/, 85, 'Alternativo'], [/metal/, 464, 'Metal'],
  [/rock/, 152, 'Rock'], [/dance|house|disco/, 113, 'Dance'], [/electr|techno|ambient/, 106, 'Electro'],
  [/jazz/, 129, 'Jazz'], [/blues/, 153, 'Blues'], [/folk|singer/, 466, 'Folk'], [/reggae/, 144, 'Reggae'],
  [/cumbia/, 71, 'Cumbia'], [/salsa/, 67, 'Salsa'], [/mexican|ranchera|regional|norte/, 65, 'Música mexicana'],
  [/latin|latino/, 197, 'Latino'], [/country/, 84, 'Country'], [/classical|clásica/, 98, 'Clásica'],
  [/brazil|bossa|mpb|brasil/, 75, 'Música brasileña'], [/soundtrack|bandas sonoras|película/, 173, 'Bandas sonoras'], [/pop/, 132, 'Pop'],
];
const genreOf = (name: string) => GENRE_IDS.find(([re]) => re.test(name.toLowerCase()));

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const db = adminClient();

  const jwt = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') ?? '';
  const { data: auth } = jwt.split('.').length === 3 ? await db.auth.getUser(jwt) : { data: { user: null } };
  const uid = auth.user?.id ?? null;

  const { data: taste } = uid ? await db.from('user_taste').select('genres, artists, updated_at').eq('user_id', uid).maybeSingle<Taste>() : { data: null };
  const bucket = Math.floor(Date.now() / (6 * 3600_000));
  // The key changes when the person edits their taste, so new answers show at once.
  const tasteVersion = taste?.updated_at ? new Date(taste.updated_at).getTime() : 0;
  const key = `home:${uid ?? 'anon'}:${bucket}:${tasteVersion}`;

  // What this person actually adds (collections, shelf, ratings) — newest first.
  const mine = uid
    ? await db
        .from('collection_albums')
        .select('created_at, collections!inner(owner_id), album:albums(id, deezer_id, title, artist_credit, release_date, primary_type, genres, cover_thumb_url, cover_url)')
        .eq('collections.owner_id', uid)
        .order('created_at', { ascending: false })
        .limit(40)
    : { data: [] };
  const myAlbums = dedupeById(((mine.data ?? []) as unknown as { album: MyAlbum | null }[]).map((r) => r.album).filter(Boolean) as MyAlbum[]);
  const { data: cached } = await db.from('catalog_search_cache').select('results').eq('q', key).maybeSingle();

  let sections: Section[] | null = cached?.results ?? null;
  if (!sections) {
    const artists = (taste?.artists ?? []).slice(0, 6);
    const genres = (taste?.genres ?? []).filter((g) => g.id).slice(0, 3);

    // "Para ti": genres weighted by the questionnaire (×3) and by what they add (×1 per album).
    const weight = new Map<number, { n: number; label: string }>();
    for (const g of taste?.genres ?? []) weight.set(g.id, { n: (weight.get(g.id)?.n ?? 0) + 3, label: g.name });
    for (const a of myAlbums) for (const name of a.genres ?? []) {
      const hit = genreOf(name);
      if (hit) weight.set(hit[1], { n: (weight.get(hit[1])?.n ?? 0) + 1, label: weight.get(hit[1])?.label ?? hit[2] });
    }
    const topGenres = [...weight.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 3);
    const seedArtist = artists[0];

    const [forYou, fromArtists, related, byGenre, charts] = await Promise.all([
      Promise.all(topGenres.map(([id]) => chartAlbums(fetch, id, 8))).then((lists) => {
        // interleave so every top genre shows up early
        const out: AlbumHit[] = [];
        for (let i = 0; i < 8; i++) for (const l of lists) if (l[i]) out.push(l[i]);
        const have = new Set(myAlbums.map((a) => a.deezer_id));
        return dedupeAlbums(out).filter((a) => !have.has(a.deezer_id)).slice(0, 16);
      }),
      Promise.all(artists.map((a) => newestAlbums(fetch, a.deezer_id, a.name, 2))).then((l) => l.flat()),
      seedArtist
        ? relatedArtists(fetch, seedArtist.deezer_id, 6).then((rs) => Promise.all(rs.map((r) => newestAlbums(fetch, r.deezer_id, r.name, 1))).then((l) => l.flat()))
        : Promise.resolve([] as AlbumHit[]),
      Promise.all(genres.filter((g) => !topGenres.slice(0, 1).some(([id]) => id === g.id)).map((g) => chartAlbums(fetch, g.id, 12).then((albums) => ({ g, albums })))),
      chartAlbums(fetch, 0, 12),
    ]);

    sections = [];
    if (forYou.length) sections.push({ key: 'for_you', albums: forYou as Section['albums'] });
    if (fromArtists.length) sections.push({ key: 'artists_new', albums: dedupeAlbums(fromArtists.sort((a, b) => (b.year ?? 0) - (a.year ?? 0))) as Section['albums'] });
    if (related.length) sections.push({ key: 'related', label: seedArtist.name, albums: dedupeAlbums(related) as Section['albums'] });
    for (const { g, albums } of byGenre) if (albums.length) sections.push({ key: 'genre', label: g.name, albums: albums as Section['albums'] });
    if (charts.length) sections.push({ key: 'charts', albums: charts as Section['albums'] });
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
        id: a.id, deezer_id: a.deezer_id, mbid: null, title: a.title, artist_credit: a.artist_credit,
        year: a.release_date ? Number(String(a.release_date).slice(0, 4)) : null,
        primary_type: a.primary_type === 'ep' ? 'ep' : a.primary_type === 'single' ? 'single' : 'album',
        secondary_types: [], cover_thumb_url: a.cover_thumb_url, cover_url: a.cover_url,
      })),
    });
  }
  return json({ has_taste: Boolean(taste), sections: out });
});

type MyAlbum = { id: string; deezer_id: number; title: string; artist_credit: string; release_date: string | null; primary_type: string; genres: string[]; cover_thumb_url: string | null; cover_url: string | null };
function dedupeById(list: MyAlbum[]) {
  const seen = new Set<string>();
  return list.filter((a) => (seen.has(a.id) ? false : (seen.add(a.id), true)));
}

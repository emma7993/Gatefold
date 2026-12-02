// Personalized home: newest from your artists, artists like them, what's hot
// in your genres, global charts and what just arrived on Gatefold.
// Built from the person's questionnaire (user_taste); cached 6 h per person.
import { chartAlbums, dedupeAlbums, newestAlbums, relatedArtists, type AlbumHit } from '../_shared/deezer.ts';
import { adminClient, cors, json } from '../_shared/http.ts';

type Section = { key: 'artists_new' | 'related' | 'genre' | 'charts' | 'recent'; label?: string; albums: (AlbumHit & { id: string | null })[] };
type Taste = { genres: { id: number; name: string }[]; artists: { deezer_id: number; name: string }[] };

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const db = adminClient();

  const jwt = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') ?? '';
  const { data: auth } = jwt.split('.').length === 3 ? await db.auth.getUser(jwt) : { data: { user: null } };
  const uid = auth.user?.id ?? null;

  const { data: taste } = uid ? await db.from('user_taste').select('genres, artists').eq('user_id', uid).maybeSingle<Taste>() : { data: null };
  const bucket = Math.floor(Date.now() / (6 * 3600_000));
  const key = `home:${uid ?? 'anon'}:${bucket}`;
  const { data: cached } = await db.from('catalog_search_cache').select('results').eq('q', key).maybeSingle();

  let sections: Section[] | null = cached?.results ?? null;
  if (!sections) {
    const artists = (taste?.artists ?? []).slice(0, 6);
    const genres = (taste?.genres ?? []).filter((g) => g.id).slice(0, 3);
    const seedArtist = artists[0];

    const [fromArtists, related, byGenre, charts] = await Promise.all([
      Promise.all(artists.map((a) => newestAlbums(fetch, a.deezer_id, a.name, 2))).then((l) => l.flat()),
      seedArtist
        ? relatedArtists(fetch, seedArtist.deezer_id, 6).then((rs) => Promise.all(rs.map((r) => newestAlbums(fetch, r.deezer_id, r.name, 1))).then((l) => l.flat()))
        : Promise.resolve([] as AlbumHit[]),
      Promise.all(genres.map((g) => chartAlbums(fetch, g.id, 12).then((albums) => ({ g, albums })))),
      chartAlbums(fetch, 0, 12),
    ]);

    sections = [];
    if (fromArtists.length) sections.push({ key: 'artists_new', albums: dedupeAlbums(fromArtists.sort((a, b) => (b.year ?? 0) - (a.year ?? 0))) as Section['albums'] });
    if (related.length) sections.push({ key: 'related', label: seedArtist.name, albums: dedupeAlbums(related) as Section['albums'] });
    for (const { g, albums } of byGenre) if (albums.length) sections.push({ key: 'genre', label: g.name, albums: albums as Section['albums'] });
    if (charts.length) sections.push({ key: 'charts', albums: charts as Section['albums'] });
    await db.from('catalog_search_cache').upsert({ q: key, results: sections, fetched_at: new Date().toISOString() });
  }

  // Local ids (instant open) + what just arrived on Gatefold.
  const ids = [...new Set(sections.flatMap((s) => s.albums.map((a) => a.deezer_id)).filter(Boolean))];
  const [{ data: local }, { data: recent }] = await Promise.all([
    ids.length ? db.from('albums').select('id, deezer_id').in('deezer_id', ids) : Promise.resolve({ data: [] as { id: string; deezer_id: number }[] }),
    db.from('albums').select('id, deezer_id, title, artist_credit, release_date, primary_type, cover_thumb_url, cover_url').order('created_at', { ascending: false }).limit(12),
  ]);
  const byDz = new Map((local ?? []).map((a) => [Number(a.deezer_id), a.id]));
  const out = sections.map((s) => ({ ...s, albums: s.albums.map((a) => ({ ...a, id: byDz.get(a.deezer_id) ?? null })) }));
  if (recent?.length) {
    out.push({
      key: 'recent',
      albums: recent.map((a) => ({
        id: a.id, deezer_id: a.deezer_id, mbid: null, title: a.title, artist_credit: a.artist_credit,
        year: a.release_date ? Number(String(a.release_date).slice(0, 4)) : null,
        primary_type: a.primary_type === 'ep' ? 'ep' : a.primary_type === 'single' ? 'single' : 'album',
        secondary_types: [], cover_thumb_url: a.cover_thumb_url, cover_url: a.cover_url,
      })),
    });
  }
  return json({ has_taste: Boolean(taste), sections: out });
});

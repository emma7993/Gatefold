// Offline tests for the catalog logic, using real API responses saved in
// ./fixtures. Run:  node --experimental-strip-types --test supabase/functions/_shared/catalog.test.ts
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import {
  barcodeVariants,
  bestMatch,
  lookupBarcode,
  coreTitle,
  detectPlatform,
  importAlbum,
  mapFormat,
  normalize,
  parseMbDate,
  rankArtists,
  rankReleaseGroups,
  rankReleases,
  splitDiscography,
  searchUrl,
  type Http,
} from './catalog.ts';

const fx = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

test('normalize and coreTitle ignore accents, case and edition noise', () => {
  assert.equal(normalize('Hasta la Raíz'), 'hasta la raiz');
  assert.equal(coreTitle('Hasta la Raíz (Edición Especial)'), 'hasta la raiz');
  assert.equal(coreTitle('Mañana - EP'), 'manana');
  assert.equal(coreTitle('OK Computer [Remastered]'), 'ok computer');
});

test('dates keep their precision', () => {
  assert.deepEqual(parseMbDate('2015-03-17'), { date: '2015-03-17', precision: 'day' });
  assert.deepEqual(parseMbDate('2010-04'), { date: '2010-04-01', precision: 'month' });
  assert.deepEqual(parseMbDate('1994'), { date: '1994-01-01', precision: 'year' });
  assert.deepEqual(parseMbDate(undefined), { date: null, precision: null });
});

test('ranking puts the famous album first (Kind of Blue → Miles Davis)', () => {
  const groups = fx('mb-search-kind-of-blue.json')['release-groups'];
  const top = rankReleaseGroups('kind of blue', groups)[0];
  assert.equal(top.title, 'Kind of Blue');
  assert.match(top['artist-credit'][0].name, /Miles Davis/);
});

test('an exact artist name surfaces that artist (cuco → Cuco, not Cuco Sánchez)', () => {
  const groups = fx('mb-search-cuco.json')['release-groups'];
  const top3 = rankReleaseGroups('cuco', groups, 3);
  assert.ok(top3.every((rg) => rg['artist-credit'][0].name === 'Cuco'), top3.map((r) => r.title).join(', '));
  assert.ok(!top3.some((rg) => (rg['secondary-types'] ?? []).includes('Live')), 'live albums are pushed down');
});

test('canonical edition = earliest official, worldwide wins ties', () => {
  const rels = fx('mb-rg-hasta-la-raiz.json').releases;
  assert.equal(rankReleases(rels)[0].country, 'XW');
});

test('formats and platforms', () => {
  assert.equal(mapFormat('12" Vinyl'), 'vinyl');
  assert.equal(mapFormat('CD'), 'cd');
  assert.equal(mapFormat('Digital Media'), 'digital');
  assert.equal(mapFormat('Cassette'), 'cassette');
  assert.equal(detectPlatform('https://open.spotify.com/album/abc'), 'spotify');
  assert.equal(detectPlatform('https://music.apple.com/mx/album/x/1'), 'apple_music');
  assert.equal(detectPlatform('https://www.deezer.com/album/11674750'), 'deezer');
  assert.equal(detectPlatform('https://www.amazon.com/gp/product/B00TV4T2KU'), null, 'a store page is not Amazon Music');
  assert.equal(searchUrl('spotify', 'Natalia Lafourcade', 'Hasta la raíz'), 'https://open.spotify.com/search/Natalia%20Lafourcade%20Hasta%20la%20ra%C3%ADz');
});

test('bestMatch requires the same artist and a matching title', () => {
  const c = (title: string, artist: string) => ({ title, artist, url: `https://x/${title}` });
  assert.equal(bestMatch([c('Hasta La Raíz - Single', 'La Zenda Norteña')], 'Hasta la raíz', 'Natalia Lafourcade'), null);
  assert.equal(bestMatch([c('Un Canto por México, Vol. 1', 'Natalia Lafourcade')], 'Hasta la raíz', 'Natalia Lafourcade'), null);
  const exact = c('Hasta la Raíz', 'Natalia Lafourcade');
  const special = c('Hasta la Raíz (Edición Especial)', 'Natalia Lafourcade');
  assert.equal(bestMatch([special, exact], 'Hasta la raíz', 'Natalia Lafourcade'), exact, 'exact beats special edition');
  assert.equal(bestMatch([special], 'Hasta la raíz', 'Natalia Lafourcade'), special);
});

test('importAlbum builds album, tracklist, edition and links from real responses', async () => {
  const calls: string[] = [];
  const http: Http = async (url, init) => {
    calls.push(`${init?.method ?? 'GET'} ${url.split('?')[0]}`);
    if (url.includes('/release-group/9aa5eade') && init?.method === 'HEAD') return new Response(null, { status: 307 });
    if (url.includes('/ws/2/release-group/9aa5eade')) return json(fx('mb-rg-hasta-la-raiz.json'));
    if (url.includes('/ws/2/release/77dbdbe3')) return json(fx('mb-release-77dbdbe3-6593-4c3b-be57-11b1e6511ea7.json'));
    if (url.includes('/ws/2/release/5b7e6d3e')) return json(fx('mb-release-5b7e6d3e-136e-4898-b0a6-b03c0a554850.json'));
    if (url.startsWith('https://itunes.apple.com/search')) return json(fx('itunes-search.json'));
    if (url.startsWith('https://api.deezer.com/album/upc:')) return json(fx('deezer-upc.json'));
    if (url.startsWith('https://api.deezer.com/search/album')) return json(fx('deezer-search.json'));
    return json({ error: 'unexpected ' + url }, 500);
  };

  const imp = await importAlbum(http, '9aa5eade-0bc3-4b6a-b3c3-1801023794e4');

  assert.equal(imp.album.title, 'Hasta la raíz');
  assert.equal(imp.album.artist_credit, 'Natalia Lafourcade');
  assert.equal(imp.album.release_date, '2015-03-17');
  assert.equal(imp.album.discogs_master_id, 846474);
  assert.equal(imp.album.tracklist.length, 12);
  assert.deepEqual(imp.album.tracklist[0], { disc: 1, pos: 1, number: '1', title: 'Hasta la raíz', length_ms: 221000 });
  assert.ok(imp.album.genres.includes('folk pop'));
  assert.match(imp.album.cover_url ?? '', /dzcdn\.net/, 'fast Deezer CDN cover preferred over Cover Art Archive');

  assert.equal(imp.release?.country, 'XW', 'tracklist comes from the worldwide edition');
  assert.equal(imp.release?.barcode, null, 'the XW edition has no barcode of its own');
  assert.deepEqual(imp.artists.map((a) => a.name), ['Natalia Lafourcade']);

  assert.equal(imp.links.apple_music.source, 'itunes_api');
  assert.match(imp.links.apple_music.url, /^https:\/\/music\.apple\.com\/mx\/album\/hasta-la-ra%C3%ADz\/1798846067$/, 'exact title, no tracking params');
  assert.equal(imp.links.deezer.source, 'deezer_api');
  assert.equal(imp.links.deezer.url, 'https://www.deezer.com/album/11674750');
  assert.equal(imp.links.spotify.is_search_fallback, true);
  assert.match(imp.links.spotify.url, /^https:\/\/open\.spotify\.com\/search\//);

  assert.ok(calls.some((c) => c.includes('/release/5b7e6d3e')), 'looked up a second edition to find a barcode');
  assert.ok(calls.some((c) => c.includes('deezer.com/album/upc:888750733320')), 'used that barcode with Deezer');
});

test('artist search: exact, popular artist first', () => {
  const cuco = rankArtists('cuco', fx('mb-artist-search-cuco.json').artists);
  assert.equal(cuco[0].name, 'Cuco');
  assert.equal(cuco[0].country, 'US');
  const nl = rankArtists('natalia lafourcade', fx('mb-artist-search-natalia-lafourcade.json').artists);
  assert.equal(nl[0].name, 'Natalia Lafourcade');
  const rh = rankArtists('radiohead', fx('mb-artist-search-radiohead.json').artists);
  assert.equal(rh[0].name, 'Radiohead');
});

test('discography: studio albums in order, promo one-offs dropped', () => {
  const { albums, eps } = splitDiscography(fx('mb-artist-discog-radiohead.json')['release-groups']);
  assert.deepEqual(albums.map((a) => a.title), [
    'Pablo Honey', 'The Bends', 'OK Computer', 'Kid A', 'Amnesiac',
    'Hail to the Thief', 'In Rainbows', 'The King of Limbs', 'A Moon Shaped Pool',
  ]);
  assert.ok(eps.length >= 5 && eps.every((e) => e.release_count >= 2), eps.map((e) => e.title).join(', '));
  assert.ok(albums.every((a) => a.cover_thumb_url.endsWith('/front-250')));
});

test('barcodes: EAN-13 and UPC-A are the same product', () => {
  assert.deepEqual(barcodeVariants('0888750733320'), ['0888750733320', '888750733320']);
  assert.deepEqual(barcodeVariants('888750733320'), ['888750733320', '0888750733320']);
  assert.deepEqual(barcodeVariants('12 34'), []);
});

test('lookupBarcode finds the exact edition (Hasta la raíz, Mexican CD)', async () => {
  const http: Http = async (url) => {
    if (url.includes('/ws/2/release?query=barcode%3A888750733320')) return json(fx('mb-barcode-888750733320.json'));
    return json({ releases: [] });
  };
  const hit = await lookupBarcode(http, '888750733320');
  assert.equal(hit?.rgMbid, '9aa5eade-0bc3-4b6a-b3c3-1801023794e4');
  assert.equal(hit?.release?.format, 'cd');
  assert.equal(hit?.release?.country, 'MX');
  assert.equal(hit?.release?.barcode, '888750733320');
});

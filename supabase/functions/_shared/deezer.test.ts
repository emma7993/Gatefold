// Offline tests for the Deezer search/artist logic with real saved responses.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { dedupeAlbums, pickTop, splitArtistAlbums, toAlbumHit, toArtistHit, toTrackHit } from './deezer.ts';

const fx = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
const search = (q: string) => {
  const artists = fx(`dz-search-artist-${q}.json`).data.map(toArtistHit);
  const albums = dedupeAlbums(fx(`dz-search-album-${q}.json`).data.map((a: never) => toAlbumHit(a)));
  const tracks = fx(`dz-search-track-${q}.json`).data.map(toTrackHit);
  return { artists, albums, tracks };
};

test('"anderson paak" → the artist is the top result', () => {
  const { artists, albums, tracks } = search('anderson-paak');
  const top = pickTop('anderson paak', artists, albums, tracks);
  assert.equal(top?.kind, 'artist');
  assert.equal(top?.kind === 'artist' && top.item.name, 'Anderson .Paak');
});

test('"kind of blue" → Miles Davis album is the top result', () => {
  const { artists, albums, tracks } = search('kind-of-blue');
  const top = pickTop('kind of blue', artists, albums, tracks);
  assert.equal(top?.kind, 'album');
  assert.equal(top?.kind === 'album' && top.item.artist_credit, 'Miles Davis');
});

test('editions of the same album are shown once', () => {
  const list = [
    { title: 'Kind Of Blue', artist_credit: 'Miles Davis' },
    { title: 'Kind Of Blue (Legacy Edition)', artist_credit: 'Miles Davis' },
    { title: 'Kind of Blue', artist_credit: 'Piano Miles' },
  ];
  assert.deepEqual(dedupeAlbums(list).map((a) => a.artist_credit), ['Miles Davis', 'Piano Miles']);
});

test('artist page: newest first, no instrumental versions', () => {
  const { albums, eps } = splitArtistAlbums('Anderson .Paak', fx('dz-artist-albums.json').data);
  const titles = albums.map((a) => a.title);
  assert.ok(titles.includes('Ventura') && titles.includes('Oxnard') && titles.includes('Yes Lawd!'), titles.join(', '));
  assert.ok(!titles.some((t) => /instrumental/i.test(t)), 'no instrumentals');
  assert.ok(titles.indexOf('Ventura') < titles.indexOf('Oxnard'), 'newest first');
  assert.ok(eps.every((e) => e.primary_type === 'ep'));
});

import { bestAlbum, scoreCandidates } from './deezer.ts';

test('recommendations: artists shared by several of your favourites rank first', () => {
  const rel = (f: string) => fx(f).data.map(toArtistHit);
  const related = new Map([
    [6474027, rel('dz-related-6474027.json')],
    [2056, rel('dz-related-erykah.json')],
  ]);
  const seeds = [
    { deezer_id: 6474027, name: 'Anderson .Paak', weight: 3 },
    { deezer_id: 2056, name: 'Erykah Badu', weight: 3 },
  ];
  const ranked = scoreCandidates(seeds, related, new Set(), new Set([6474027, 2056]));
  const top5 = ranked.slice(0, 5).map((c) => c.artist.name);
  const shared = ['NxWorries', 'Terrace Martin', 'The Internet', 'Masego', 'Thundercat'];
  assert.ok(top5.filter((n) => shared.includes(n)).length >= 4, top5.join(', '));
  assert.ok(!ranked.some((c) => c.artist.name === 'Anderson .Paak'), 'seeds themselves are not recommended');
});

test('recommendations: disliked artists never show up', () => {
  const related = new Map([[6474027, fx('dz-related-6474027.json').data.map(toArtistHit)]]);
  const nx = related.get(6474027)![0];
  const ranked = scoreCandidates([{ deezer_id: 6474027, name: 'Anderson .Paak', weight: 3 }], related, new Set([nx.deezer_id]), new Set());
  assert.ok(!ranked.some((c) => c.artist.deezer_id === nx.deezer_id));
});

test('best album = most-loved real album, skipping singles and what you already have', () => {
  const list = fx('dz-candidate-albums.json').data;
  assert.equal(bestAlbum(list, 'The Internet', new Set())?.title, 'Ego Death');
  const egoDeath = list.find((a: { title: string }) => a.title === 'Ego Death').id;
  assert.equal(bestAlbum(list, 'The Internet', new Set([egoDeath]))?.title, 'Hive Mind', 'already owned → next best');
  const fake = [
    { id: 1, title: 'Greatest Hits', record_type: 'album', fans: 99999 },
    { id: 2, title: 'Live at Red Rocks', record_type: 'album', fans: 50000 },
    { id: 3, title: 'Real Album', record_type: 'album', fans: 10 },
  ];
  assert.equal(bestAlbum(fake as never, 'X', new Set())?.title, 'Real Album', 'no best-ofs or live albums');
});

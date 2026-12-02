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

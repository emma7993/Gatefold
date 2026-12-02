// Live check against the real services: search, take the top hit, import it.
//   node --experimental-strip-types scripts/try-catalog.ts "ok computer" "el mal querer"
import { importAlbum, searchAlbums } from '../supabase/functions/_shared/catalog.ts';

const http = (url: string, init?: RequestInit) => fetch(url, init);
for (const q of process.argv.slice(2)) {
  const t0 = Date.now();
  const results = await searchAlbums(http, q, 5);
  const top = results[0];
  console.log(`\n## "${q}" → ${results.map((r) => `${r.title} — ${r.artist_credit} (${r.year})`).slice(0, 3).join(' | ')}`);
  if (!top) continue;
  await new Promise((r) => setTimeout(r, 1100));
  const imp = await importAlbum(http, top.mbid);
  const exact = Object.entries(imp.links).filter(([, l]) => !l.is_search_fallback).map(([p, l]) => `${p}(${l.source})`);
  console.log(`   ${imp.album.title} · ${imp.album.release_date} · ${imp.album.tracklist.length} canciones · portada: ${imp.album.cover_url ? 'sí' : 'no'} · géneros: ${imp.album.genres.slice(0, 3).join(', ')}`);
  console.log(`   edición: ${imp.release?.country} ${imp.release?.format_detail} · enlaces exactos: ${exact.join(', ') || 'ninguno'} · ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  await new Promise((r) => setTimeout(r, 1100));
}

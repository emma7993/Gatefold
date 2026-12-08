// Importar desde Spotify: people download their own data from Spotify
// (Privacidad → Descargar tus datos) and pick the .zip here. It is read on the
// device; only the artists they choose are saved (to user_taste, as favourites).
import { unzipSync, strFromU8 } from 'fflate';

export type SpotifySummary = {
  artists: { name: string; minutes: number }[];
  albums: { artist: string; album: string; minutes: number }[];
  hours: number;
  from: string | null;
  to: string | null;
  files: number;
};

type ShortPlay = { endTime?: string; artistName?: string; trackName?: string; msPlayed?: number };
type ExtendedPlay = {
  ts?: string;
  ms_played?: number;
  master_metadata_album_artist_name?: string | null;
  master_metadata_album_album_name?: string | null;
};
type Library = { tracks?: { artist?: string; album?: string }[]; albums?: { artist?: string; album?: string }[]; artists?: { name?: string }[] };

// Files we read; everything else in the zip is ignored (and never leaves the device).
const WANTED = /(StreamingHistory|Streaming_History_Audio|YourLibrary)[^/]*\.json$/i;
const MAX_FILE = 60 * 1024 * 1024;

/** Reads a Spotify export: a .zip, or the .json files inside it. */
export async function readSpotifyFiles(files: { name: string; data: Uint8Array }[]): Promise<SpotifySummary> {
  const texts: { name: string; text: string }[] = [];
  for (const f of files) {
    if (/\.zip$/i.test(f.name)) {
      const out = unzipSync(f.data, { filter: (e) => WANTED.test(e.name) && e.originalSize <= MAX_FILE });
      for (const [name, bytes] of Object.entries(out)) texts.push({ name, text: strFromU8(bytes) });
    } else if (/\.json$/i.test(f.name)) {
      texts.push({ name: f.name, text: strFromU8(f.data) });
    }
  }
  return summarize(texts);
}

export function summarize(files: { name: string; text: string }[]): SpotifySummary {
  const artists = new Map<string, { name: string; ms: number }>();
  const albums = new Map<string, { artist: string; album: string; ms: number }>();
  let total = 0;
  let from: string | null = null;
  let to: string | null = null;
  let used = 0;
  const addArtist = (name: string | null | undefined, ms: number) => {
    const n = name?.trim();
    if (!n) return;
    const k = n.toLowerCase();
    const a = artists.get(k) ?? { name: n, ms: 0 };
    a.ms += ms;
    artists.set(k, a);
  };
  const addAlbum = (artist: string | null | undefined, album: string | null | undefined, ms: number) => {
    const ar = artist?.trim();
    const al = album?.trim();
    if (!ar || !al) return;
    const k = `${ar.toLowerCase()}\u0000${al.toLowerCase()}`;
    const a = albums.get(k) ?? { artist: ar, album: al, ms: 0 };
    a.ms += ms;
    albums.set(k, a);
  };
  const seen = (d: string | undefined) => {
    if (!d) return;
    const day = d.slice(0, 10);
    if (!from || day < from) from = day;
    if (!to || day > to) to = day;
  };

  for (const f of files) {
    let data: unknown;
    try {
      data = JSON.parse(f.text);
    } catch {
      continue;
    }
    if (Array.isArray(data)) {
      let any = false;
      for (const p of data as (ShortPlay & ExtendedPlay)[]) {
        if (p.ms_played != null) {
          // Extended history: has the album.
          const ms = p.ms_played;
          if (ms < 30_000) continue; // skips, not listens
          addArtist(p.master_metadata_album_artist_name, ms);
          addAlbum(p.master_metadata_album_artist_name, p.master_metadata_album_album_name, ms);
          total += ms;
          seen(p.ts);
          any = true;
        } else if (p.msPlayed != null) {
          const ms = p.msPlayed;
          if (ms < 30_000) continue;
          addArtist(p.artistName, ms);
          total += ms;
          seen(p.endTime);
          any = true;
        }
      }
      if (any) used++;
    } else if (data && typeof data === 'object' && ('tracks' in data || 'albums' in data)) {
      // Library: a saved album counts like an hour of listening, a saved song like 4 minutes.
      const lib = data as Library;
      for (const a of lib.albums ?? []) {
        addArtist(a.artist, 3_600_000);
        addAlbum(a.artist, a.album, 3_600_000);
      }
      for (const tr of lib.tracks ?? []) {
        addArtist(tr.artist, 240_000);
        addAlbum(tr.artist, tr.album, 240_000);
      }
      used++;
    }
  }

  const minutes = (ms: number) => Math.round(ms / 60_000);
  return {
    artists: [...artists.values()].sort((a, b) => b.ms - a.ms).slice(0, 40).map((a) => ({ name: a.name, minutes: minutes(a.ms) })),
    albums: [...albums.values()]
      .filter((a) => a.ms >= 30 * 60_000) // at least half an hour
      .sort((a, b) => b.ms - a.ms)
      .slice(0, 24)
      .map((a) => ({ artist: a.artist, album: a.album, minutes: minutes(a.ms) })),
    hours: Math.round(total / 3_600_000),
    from,
    to,
    files: used,
  };
}

/** Loose name match: "The Beatles" ≈ "Beatles", accents and case ignored. */
export function sameName(a: string, b: string) {
  const n = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/^the\s+/, '')
      .replace(/[^a-z0-9]+/g, '');
  return n(a) === n(b);
}

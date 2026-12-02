import { Linking, Platform as RNPlatform } from 'react-native';

import type { AlbumLink, Platform } from './types';
import { PLATFORMS } from './types';

/** Same search URLs the server uses when there is no exact album link. */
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

/** All six platforms, using stored links and filling the gaps with searches. */
export function linksFor(stored: AlbumLink[], artist: string, title: string): AlbumLink[] {
  const byPlatform = new Map(stored.map((l) => [l.platform, l]));
  return PLATFORMS.map(
    (p) => byPlatform.get(p) ?? { platform: p, url: searchUrl(p, artist, title), source: 'search', is_search_fallback: true },
  );
}

export async function openExternal(url: string) {
  if (RNPlatform.OS === 'web') {
    window.open(url, '_blank', 'noopener');
    return;
  }
  await Linking.openURL(url); // universal links open the platform's app when installed
}

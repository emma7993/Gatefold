// Hand-written row types for what the app uses today.
// TODO: replace with `supabase gen types typescript` once the project exists.

export const PLATFORMS = ['spotify', 'apple_music', 'youtube_music', 'deezer', 'tidal', 'amazon_music'] as const;
export type Platform = (typeof PLATFORMS)[number];

export type Profile = {
  id: string;
  username: string | null;
  display_name: string | null;
  bio: string | null;
  avatar_url: string | null;
  location: string | null;
  preferred_platform: Platform | null;
  is_private: boolean;
  shelf_public: boolean;
  role: 'user' | 'curator' | 'staff';
  locale: string;
  followers_count: number;
  following_count: number;
  onboarded_at: string | null;
  created_at: string;
};

export type Album = {
  id: string;
  mbid: string | null;
  title: string;
  artist_credit: string;
  release_date: string | null;
  cover_url: string | null;
  cover_thumb_url: string | null;
};

export type Track = { disc: number; pos: number; number: string; title: string; length_ms: number | null };

export type AlbumLink = {
  platform: Platform;
  url: string;
  source: string;
  is_search_fallback: boolean;
};

export type AlbumStats = {
  ratings_count: number;
  ratings_sum: number;
  ratings_hist: number[];
  listens_count: number;
  reviews_count: number;
  collectors_count: number;
};

export type AlbumDetail = Album & {
  primary_type: 'album' | 'ep' | 'single' | 'broadcast' | 'other';
  secondary_types: string[];
  release_date_precision: 'year' | 'month' | 'day' | null;
  genres: string[];
  tracklist: Track[];
  album_links: AlbumLink[];
  album_stats: AlbumStats | AlbumStats[] | null;
  album_artists?: { position: number; artist: { mbid: string | null; name: string } | null }[];
};

/** One row of catalog-search. `id` is set when the album is already in our catalog. */
export type SearchResult = {
  id: string | null;
  mbid: string;
  title: string;
  artist_credit: string;
  year: number | null;
  primary_type: string;
  secondary_types: string[];
  cover_thumb_url: string | null;
};

export type FollowState = 'self' | 'following' | 'requested' | 'none';

export type ArtistResult = {
  mbid: string;
  name: string;
  disambiguation: string | null;
  type: string | null;
  country: string | null;
  begin_year: number | null;
};

export type ArtistPage = {
  artist: ArtistResult & { genres: string[]; area: string | null; end_year: number | null };
  albums: SearchResult[];
  eps: SearchResult[];
};

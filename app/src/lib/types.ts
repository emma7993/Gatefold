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

export type FollowState = 'self' | 'following' | 'requested' | 'none';

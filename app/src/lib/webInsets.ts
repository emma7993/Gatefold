import { Platform } from 'react-native';

/**
 * Netlify's free plan pins a "Powered by Netlify" badge (≈64 px tall) to the
 * bottom-right corner. We no longer host there (Cloudflare Pages has no badge),
 * but keep the guard in case an old Netlify URL is opened.
 */
export const badgeInset =
  Platform.OS === 'web' && typeof window !== 'undefined' && /\.netlify\.app$/.test(window.location.hostname) ? 64 : 0;

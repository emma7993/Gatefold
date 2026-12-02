import { Platform } from 'react-native';

/**
 * Netlify's free plan pins a "Powered by Netlify" badge (≈64 px tall) to the
 * bottom-right corner and it cannot be removed on that plan. On that host we
 * leave room for it so it never covers tabs or buttons.
 */
export const badgeInset =
  Platform.OS === 'web' && typeof window !== 'undefined' && /\.netlify\.app$/.test(window.location.hostname) ? 64 : 0;

import { Platform, Share } from 'react-native';

import { track } from '@/lib/analytics';

/**
 * Share a link with the system share sheet (WhatsApp, Instagram, Messages…).
 * Browsers without a share sheet (most desktops) copy it instead.
 * Returns 'copied' when the link went to the clipboard.
 */
export async function shareLink(url: string, title?: string): Promise<'shared' | 'copied' | 'cancelled'> {
  track('share_link', { page: url.replace(/^https?:\/\/[^/]+/, '').split('/')[1] ?? '' });
  if (Platform.OS === 'web') {
    const nav = typeof navigator !== 'undefined' ? navigator : undefined;
    if (nav?.share) {
      try {
        await nav.share({ title, url });
        return 'shared';
      } catch (e) {
        if ((e as { name?: string })?.name === 'AbortError') return 'cancelled';
      }
    }
    try {
      await nav?.clipboard?.writeText(url);
      return 'copied';
    } catch {
      window.prompt(title ?? '', url);
      return 'copied';
    }
  }
  const r = await Share.share({ message: url, url, title });
  return r.action === Share.dismissedAction ? 'cancelled' : 'shared';
}

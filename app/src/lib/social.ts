import { supabase } from '@/lib/supabase';

/** "ahora", "5 min", "3 h", "2 d", then a short date. */
export function timeAgo(iso: string, lang = 'es', now = Date.now()) {
  const s = Math.max(0, (now - new Date(iso).getTime()) / 1000);
  const es = lang.startsWith('es');
  if (s < 60) return es ? 'ahora' : 'now';
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86400) return `${Math.floor(s / 3600)} h`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)} d`;
  return new Date(iso).toLocaleDateString(lang, { day: 'numeric', month: 'short' });
}

/** Unread notifications (for the bell badge). */
export async function unreadCount(me: string) {
  const { count } = await supabase.from('notifications').select('id', { count: 'exact', head: true }).eq('recipient_id', me).is('read_at', null);
  return count ?? 0;
}

export function toggleReviewLike(me: string, reviewId: string, like: boolean) {
  return like
    ? supabase.from('review_likes').insert({ user_id: me, review_id: reviewId })
    : supabase.from('review_likes').delete().eq('user_id', me).eq('review_id', reviewId);
}

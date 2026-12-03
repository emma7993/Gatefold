import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Avatar } from '@/components/Avatar';
import { Cover } from '@/components/Cover';
import { EmptyState, Screen } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { timeAgo } from '@/lib/social';
import { supabase } from '@/lib/supabase';
import { colors, radius, space, type } from '@/theme';

type Note = {
  id: number;
  type: 'follow' | 'follow_request' | 'follow_accepted' | 'review_like' | 'review_comment' | 'collection_like';
  subject_id: string | null;
  read_at: string | null;
  created_at: string;
  actor: { id: string; username: string | null; display_name: string | null; avatar_url: string | null } | null;
};
type ReviewRef = { id: string; album: { title: string; cover_thumb_url: string | null; cover_url: string | null } | null };

// Notifications: follows, follow requests (accept / reject), likes and comments.
export default function Notifications() {
  const { t, i18n } = useTranslation();
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [reviews, setReviews] = useState<Record<string, ReviewRef>>({});
  const [collections, setCollections] = useState<Record<string, string>>({});
  const [answered, setAnswered] = useState<Record<number, 'accepted' | 'rejected'>>({});
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('notifications')
      .select('id, type, subject_id, read_at, created_at, actor:profiles!notifications_actor_id_fkey(id, username, display_name, avatar_url)')
      .order('created_at', { ascending: false })
      .limit(100)
      .returns<Note[]>();
    const list = data ?? [];
    const reviewIds = [...new Set(list.filter((n) => n.type === 'review_like' || n.type === 'review_comment').map((n) => n.subject_id!))];
    const collectionIds = [...new Set(list.filter((n) => n.type === 'collection_like').map((n) => n.subject_id!))];
    const [{ data: revs }, { data: cols }] = await Promise.all([
      reviewIds.length ? supabase.from('reviews').select('id, album:albums(title, cover_thumb_url, cover_url)').in('id', reviewIds).returns<ReviewRef[]>() : Promise.resolve({ data: [] as ReviewRef[] }),
      collectionIds.length ? supabase.from('collections').select('id, title').in('id', collectionIds) : Promise.resolve({ data: [] as { id: string; title: string }[] }),
    ]);
    setReviews(Object.fromEntries((revs ?? []).map((r) => [r.id, r])));
    setCollections(Object.fromEntries((cols ?? []).map((c) => [c.id, c.title])));
    setNotes(list);
    if (list.some((n) => !n.read_at)) await supabase.rpc('mark_notifications_read');
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  async function respond(n: Note, accept: boolean) {
    if (!n.actor) return;
    setError(null);
    const { error: e } = await supabase.rpc('respond_follow_request', { requester: n.actor.id, accept });
    if (e) return setError(friendlyError(e));
    setAnswered((a) => ({ ...a, [n.id]: accept ? 'accepted' : 'rejected' }));
  }

  function open(n: Note) {
    if ((n.type === 'review_like' || n.type === 'review_comment') && n.subject_id) return router.push({ pathname: '/review/[id]', params: { id: n.subject_id } });
    if (n.type === 'collection_like' && n.subject_id) return router.push({ pathname: '/collection/[id]', params: { id: n.subject_id } });
    if (n.actor?.username) router.push({ pathname: '/u/[username]', params: { username: n.actor.username } });
  }

  const requests = (notes ?? []).filter((n) => n.type === 'follow_request');
  const rest = (notes ?? []).filter((n) => n.type !== 'follow_request');

  return (
    <Screen scroll style={{ gap: space.lg, paddingBottom: space.xxl * 2 }}>
      <Stack.Screen options={{ title: '' }} />
      <Text style={[type.display, { fontSize: 28 }]}>{t('notifications.title')}</Text>
      {!notes ? <ActivityIndicator color={colors.accent} /> : null}
      {notes && notes.length === 0 ? <EmptyState title={t('notifications.empty')} body={t('notifications.emptyBody')} /> : null}
      {error ? <Text style={[type.small, { color: colors.danger }]}>{error}</Text> : null}

      {requests.length ? (
        <View style={{ gap: space.sm }}>
          <Text style={type.label}>{t('notifications.requests', { count: requests.length })}</Text>
          {requests.map((n) => (
            <View key={n.id} style={styles.row}>
              <Pressable onPress={() => open(n)} style={styles.who} accessibilityRole="button">
                <Avatar url={n.actor?.avatar_url} name={n.actor?.display_name || n.actor?.username} size={40} />
                <Text style={styles.text} numberOfLines={2}>
                  <Text style={styles.name}>{n.actor?.display_name || `@${n.actor?.username}`}</Text> {t('notifications.follow_request')}
                </Text>
              </Pressable>
              {answered[n.id] ? (
                <Text style={type.small}>{t(`notifications.${answered[n.id]}`)}</Text>
              ) : (
                <View style={{ flexDirection: 'row', gap: space.sm }}>
                  <Pressable testID={`accept-${n.actor?.username}`} onPress={() => respond(n, true)} style={[styles.btn, styles.btnPrimary]} accessibilityRole="button">
                    <Text style={styles.btnPrimaryText}>{t('notifications.accept')}</Text>
                  </Pressable>
                  <Pressable testID={`reject-${n.actor?.username}`} onPress={() => respond(n, false)} style={styles.btn} accessibilityRole="button">
                    <Text style={styles.btnText}>{t('notifications.reject')}</Text>
                  </Pressable>
                </View>
              )}
            </View>
          ))}
        </View>
      ) : null}

      {rest.length ? (
        <View style={{ gap: space.xs }}>
          {requests.length ? <Text style={type.label}>{t('notifications.activity')}</Text> : null}
          {rest.map((n) => {
            const review = n.subject_id ? reviews[n.subject_id] : undefined;
            const detail =
              n.type === 'collection_like' ? (n.subject_id && collections[n.subject_id] ? t('notifications.collection_like', { title: collections[n.subject_id] }) : t('notifications.collection_like_plain'))
              : n.type === 'review_like' || n.type === 'review_comment' ? (review?.album?.title ? t(`notifications.${n.type}`, { title: review.album.title }) : t(`notifications.${n.type}_plain`))
              : t(`notifications.${n.type}`);
            return (
              <Pressable key={n.id} onPress={() => open(n)} style={[styles.row, !n.read_at && styles.unread]} accessibilityRole="button" testID={`note-${n.id}`}>
                <Avatar url={n.actor?.avatar_url} name={n.actor?.display_name || n.actor?.username} size={40} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.text} numberOfLines={3}>
                    <Text style={styles.name}>{n.actor?.display_name || `@${n.actor?.username}`}</Text> {detail}
                  </Text>
                  <Text style={type.small}>{timeAgo(n.created_at, i18n.language)}</Text>
                </View>
                {review?.album ? <Cover uri={review.album.cover_thumb_url ?? review.album.cover_url} size={44} /> : null}
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm, paddingHorizontal: space.sm, borderRadius: radius.md },
  unread: { backgroundColor: colors.surface },
  who: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md },
  text: { flex: 1, color: colors.textMuted, fontSize: 14, lineHeight: 19 },
  name: { color: colors.text, fontWeight: '700' },
  btn: { minHeight: 34, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, justifyContent: 'center' },
  btnPrimary: { backgroundColor: colors.accent, borderColor: colors.accent },
  btnPrimaryText: { color: colors.accentText, fontWeight: '700', fontSize: 13 },
  btnText: { color: colors.text, fontWeight: '600', fontSize: 13 },
});

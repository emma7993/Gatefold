import { Ionicons } from '@expo/vector-icons';
import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Avatar } from '@/components/Avatar';
import { Cover } from '@/components/Cover';
import { EmptyState, Screen } from '@/components/ui';
import { openAlbum } from '@/lib/albums';
import { friendlyError } from '@/lib/errors';
import { timeAgo } from '@/lib/social';
import { supabase } from '@/lib/supabase';
import { colors, radius, space, type } from '@/theme';

type Note = {
  id: number;
  type: 'follow' | 'follow_request' | 'follow_accepted' | 'review_like' | 'review_comment' | 'collection_like' | 'share' | 'mention' | 'post' | 'post_mention' | 'friend_review' | 'new_release';
  subject_id: string | null;
  read_at: string | null;
  created_at: string;
  actor: { id: string; username: string | null; display_name: string | null; avatar_url: string | null } | null;
};
type ShareRef = { id: string; kind: 'album' | 'collection' | 'review' | 'shelf'; subject_id: string; message: string | null; title?: string; cover?: string | null };
type Release = { id: string; deezer_album_id: number; artist_name: string; title: string; cover_url: string | null; record_type: string };
type ReviewRef = { id: string; album: { title: string; cover_thumb_url: string | null; cover_url: string | null } | null };

// Notifications: follows, follow requests (accept / reject), likes and comments.
export default function Notifications() {
  const { t, i18n } = useTranslation();
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [reviews, setReviews] = useState<Record<string, ReviewRef>>({});
  const [collections, setCollections] = useState<Record<string, string>>({});
  const [shares, setShares] = useState<Record<string, ShareRef>>({});
  const [posts, setPosts] = useState<Record<string, string>>({});
  const [releases, setReleases] = useState<Record<string, Release>>({});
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
    const reviewIds = [...new Set(list.filter((n) => n.type === 'review_like' || n.type === 'review_comment' || n.type === 'mention' || n.type === 'friend_review').map((n) => n.subject_id!))];
    const postIds = [...new Set(list.filter((n) => (n.type === 'post' || n.type === 'post_mention') && n.subject_id).map((n) => n.subject_id!))];
    const releaseIds = [...new Set(list.filter((n) => n.type === 'new_release' && n.subject_id).map((n) => n.subject_id!))];
    const collectionIds = [...new Set(list.filter((n) => n.type === 'collection_like').map((n) => n.subject_id!))];
    const [{ data: revs }, { data: cols }] = await Promise.all([
      reviewIds.length ? supabase.from('reviews').select('id, album:albums(title, cover_thumb_url, cover_url)').in('id', reviewIds).returns<ReviewRef[]>() : Promise.resolve({ data: [] as ReviewRef[] }),
      collectionIds.length ? supabase.from('collections').select('id, title').in('id', collectionIds) : Promise.resolve({ data: [] as { id: string; title: string }[] }),
    ]);
    setReviews(Object.fromEntries((revs ?? []).map((r) => [r.id, r])));
    // News posts and new releases.
    const [{ data: ps }, { data: rel }] = await Promise.all([
      postIds.length ? supabase.from('posts').select('id, title').in('id', postIds) : Promise.resolve({ data: [] as { id: string; title: string }[] }),
      releaseIds.length
        ? supabase.from('artist_releases').select('id, deezer_album_id, artist_name, title, cover_url, record_type').in('id', releaseIds).returns<Release[]>()
        : Promise.resolve({ data: [] as Release[] }),
    ]);
    setPosts(Object.fromEntries((ps ?? []).map((x) => [x.id, x.title])));
    setReleases(Object.fromEntries((rel ?? []).map((x) => [x.id, x])));
    // Shares: the record, collection or review someone sent me.
    const shareIds = list.filter((n) => n.type === 'share' && n.subject_id).map((n) => n.subject_id!);
    if (shareIds.length) {
      const { data: sh } = await supabase.from('shares').select('id, kind, subject_id, message').in('id', shareIds).returns<ShareRef[]>();
      const rows = sh ?? [];
      const ids = (k: ShareRef['kind']) => rows.filter((r) => r.kind === k).map((r) => r.subject_id);
      const [a, c, r, u] = await Promise.all([
        ids('album').length ? supabase.from('albums').select('id, title, cover_thumb_url, cover_url').in('id', ids('album')) : Promise.resolve({ data: [] as { id: string; title: string; cover_thumb_url: string | null; cover_url: string | null }[] }),
        ids('collection').length ? supabase.from('collections').select('id, title').in('id', ids('collection')) : Promise.resolve({ data: [] as { id: string; title: string }[] }),
        ids('review').length ? supabase.from('reviews').select('id, album:albums(title, cover_thumb_url, cover_url)').in('id', ids('review')).returns<ReviewRef[]>() : Promise.resolve({ data: [] as ReviewRef[] }),
        ids('shelf').length ? supabase.from('profiles').select('id, username').in('id', ids('shelf')) : Promise.resolve({ data: [] as { id: string; username: string | null }[] }),
      ]);
      const owners = new Map((u.data ?? []).map((x) => [x.id, x.username]));
      const albums = new Map((a.data ?? []).map((x) => [x.id, x]));
      const cols = new Map((c.data ?? []).map((x) => [x.id, x]));
      const revMap = new Map((r.data ?? []).map((x) => [x.id, x]));
      for (const s of rows) {
        if (s.kind === 'album') { const x = albums.get(s.subject_id); s.title = x?.title; s.cover = x?.cover_thumb_url ?? x?.cover_url; }
        if (s.kind === 'collection') s.title = cols.get(s.subject_id)?.title;
        if (s.kind === 'shelf') s.title = owners.get(s.subject_id) ?? undefined;
        if (s.kind === 'review') { const x = revMap.get(s.subject_id); s.title = x?.album?.title; s.cover = x?.album?.cover_thumb_url ?? x?.album?.cover_url; }
      }
      setShares(Object.fromEntries(rows.map((s) => [s.id, s])));
    }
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
    const sh = n.type === 'share' && n.subject_id ? shares[n.subject_id] : undefined;
    if (sh?.kind === 'album') return router.push({ pathname: '/album/[id]', params: { id: sh.subject_id } });
    if (sh?.kind === 'collection') return router.push({ pathname: '/collection/[id]', params: { id: sh.subject_id } });
    if (sh?.kind === 'shelf' && sh.title) return router.push({ pathname: '/physical/[username]', params: { username: sh.title } });
    if (sh?.kind === 'review') return router.push({ pathname: '/review/[id]', params: { id: sh.subject_id } });
    if ((n.type === 'post' || n.type === 'post_mention') && n.subject_id) return router.push({ pathname: '/post/[id]', params: { id: n.subject_id } });
    const rel = n.type === 'new_release' && n.subject_id ? releases[n.subject_id] : undefined;
    if (rel) return void openAlbum({ deezer_id: rel.deezer_album_id });
    if ((n.type === 'review_like' || n.type === 'review_comment' || n.type === 'mention' || n.type === 'friend_review') && n.subject_id) return router.push({ pathname: '/review/[id]', params: { id: n.subject_id } });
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
            const share = n.type === 'share' && n.subject_id ? shares[n.subject_id] : undefined;
            const release = n.type === 'new_release' && n.subject_id ? releases[n.subject_id] : undefined;
            const postTitle = n.subject_id ? posts[n.subject_id] : undefined;
            const cover = release ? release.cover_url : share ? share.cover : review?.album ? review.album.cover_thumb_url ?? review.album.cover_url : undefined;
            const who = n.type === 'new_release' ? (release?.artist_name ?? '') : n.actor ? n.actor.display_name || `@${n.actor.username}` : 'Gatefold';
            const detail =
              n.type === 'new_release' ? (release ? t(release.record_type === 'ep' ? 'notifications.new_release_ep' : 'notifications.new_release', { title: release.title }) : t('notifications.new_release_plain')) :
              n.type === 'post' ? (postTitle ? t('notifications.post', { title: postTitle }) : t('notifications.post_plain')) :
              n.type === 'post_mention' ? (postTitle ? t('notifications.post_mention', { title: postTitle }) : t('notifications.mention_plain')) :
              n.type === 'share' ? (share?.title ? t(`notifications.share_${share.kind}`, { title: share.title }) : t('notifications.share_plain')) :
              n.type === 'collection_like' ? (n.subject_id && collections[n.subject_id] ? t('notifications.collection_like', { title: collections[n.subject_id] }) : t('notifications.collection_like_plain'))
              : n.type === 'review_like' || n.type === 'review_comment' || n.type === 'mention' || n.type === 'friend_review' ? (review?.album?.title ? t(`notifications.${n.type}`, { title: review.album.title }) : t(`notifications.${n.type}_plain`))
              : t(`notifications.${n.type}`);
            return (
              <Pressable key={n.id} onPress={() => open(n)} style={[styles.row, !n.read_at && styles.unread]} accessibilityRole="button" testID={`note-${n.id}`}>
                {n.type === 'new_release' ? (
                  <View style={styles.icon}>
                    <Ionicons name="sparkles" size={18} color={colors.accent} />
                  </View>
                ) : n.actor ? (
                  <Avatar url={n.actor.avatar_url} name={n.actor.display_name || n.actor.username} size={40} />
                ) : (
                  <View style={styles.icon}>
                    <Ionicons name="newspaper-outline" size={18} color={colors.accent} />
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <Text style={styles.text} numberOfLines={3}>
                    <Text style={styles.name}>{who}</Text> {detail}
                  </Text>
                  {share?.message ? <Text style={styles.quote} numberOfLines={4}>“{share.message}”</Text> : null}
                  <Text style={type.small}>{timeAgo(n.created_at, i18n.language)}</Text>
                </View>
                {cover !== undefined ? <Cover uri={cover} size={44} /> : null}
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
  icon: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
  who: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md },
  text: { flex: 1, color: colors.textMuted, fontSize: 14, lineHeight: 19 },
  name: { color: colors.text, fontWeight: '700' },
  quote: { color: colors.text, fontSize: 14, lineHeight: 19, fontStyle: 'italic', marginVertical: 2 },
  btn: { minHeight: 34, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, justifyContent: 'center' },
  btnPrimary: { backgroundColor: colors.accent, borderColor: colors.accent },
  btnPrimaryText: { color: colors.accentText, fontWeight: '700', fontSize: 13 },
  btnText: { color: colors.text, fontWeight: '600', fontSize: 13 },
});

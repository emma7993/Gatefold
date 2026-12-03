import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useAuth } from '@/auth/AuthProvider';
import { Avatar } from '@/components/Avatar';
import { Cover } from '@/components/Cover';
import { Stars } from '@/components/Stars';
import { Button } from '@/components/ui';
import { timeAgo } from '@/lib/social';
import { supabase } from '@/lib/supabase';
import { colors, radius, space, type } from '@/theme';

type Person = { id: string; username: string | null; display_name: string | null; avatar_url: string | null };
export type Activity = {
  id: number;
  verb: 'logged' | 'rated' | 'created_collection' | 'added_to_collection' | 'added_to_shelf' | 'added_to_wishlist' | 'followed';
  subject_id: string;
  created_at: string;
  meta: { rating?: number; excerpt?: string; review_id?: string; title?: string; format?: string; is_relisten?: boolean };
  actor: Person | null;
  target: Person | null;
  album: { id: string; title: string; artist_credit: string; cover_thumb_url: string | null; cover_url: string | null } | null;
};

const PAGE = 30;
const SELECT =
  'id, verb, subject_id, created_at, meta, actor:profiles!activities_actor_id_fkey(id, username, display_name, avatar_url), target:profiles!activities_target_user_id_fkey(id, username, display_name, avatar_url), album:albums(id, title, artist_credit, cover_thumb_url, cover_url)';

/**
 * One card per person + record: a rating and a diary entry for the same album
 * collapse into the newest one (keeping the review excerpt if any).
 */
export function collapse(list: Activity[]) {
  const seen = new Map<string, Activity>();
  const out: Activity[] = [];
  for (const a of list) {
    if ((a.verb === 'rated' || a.verb === 'logged') && a.album && a.actor) {
      const key = `${a.actor.id}|${a.album.id}`;
      const first = seen.get(key);
      if (first) {
        if (!first.meta.excerpt && a.meta.excerpt) first.meta = { ...first.meta, excerpt: a.meta.excerpt, review_id: a.meta.review_id };
        if (first.meta.rating == null && a.meta.rating != null) first.meta = { ...first.meta, rating: a.meta.rating };
        continue;
      }
      seen.set(key, a);
    }
    out.push(a);
  }
  return out;
}

// "Siguiendo": what the people I follow rated, reviewed, collected and bought.
export function FollowingFeed() {
  const { t, i18n } = useTranslation();
  const { session } = useAuth();
  const me = session?.user.id;
  const [items, setItems] = useState<Activity[] | null>(null);
  const [raw, setRaw] = useState<Activity[]>([]);
  const [more, setMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [suggested, setSuggested] = useState<(Person & { followers_count: number; is_private: boolean })[]>([]);
  const [followed, setFollowed] = useState<Record<string, 'following' | 'requested'>>({});

  const load = useCallback(async () => {
    const { data } = await supabase.rpc('get_feed', { page_size: PAGE }).select(SELECT);
    const list = (data ?? []) as unknown as Activity[];
    setRaw(list);
    setItems(collapse(list));
    setMore(list.length === PAGE);
    if (list.length < 8 && me) {
      // People to follow: the most followed accounts I don't follow yet.
      const [{ data: people }, { data: mine }] = await Promise.all([
        supabase.from('profiles').select('id, username, display_name, avatar_url, followers_count, is_private').neq('id', me).not('username', 'is', null).order('followers_count', { ascending: false }).limit(30),
        supabase.from('follows').select('followee_id').eq('follower_id', me),
      ]);
      const already = new Set((mine ?? []).map((f) => f.followee_id));
      setSuggested((people ?? []).filter((p) => !already.has(p.id)).slice(0, 8));
    }
  }, [me]);

  useEffect(() => {
    load();
  }, [load]);

  async function loadMore() {
    const last = raw[raw.length - 1];
    if (!last) return;
    setLoadingMore(true);
    const { data } = await supabase
      .rpc('get_feed', { before_created_at: last.created_at, before_id: last.id, page_size: PAGE })
      .select(SELECT);
    const page = (data ?? []) as unknown as Activity[];
    const all = [...raw, ...page];
    setRaw(all);
    setItems(collapse(all));
    setMore(page.length === PAGE);
    setLoadingMore(false);
  }

  async function follow(id: string) {
    const { data } = await supabase.rpc('follow_user', { target: id });
    setFollowed((f) => ({ ...f, [id]: data === 'following' ? 'following' : 'requested' }));
  }

  if (!items) return <ActivityIndicator color={colors.accent} style={{ marginTop: space.xxl }} />;

  return (
    <View style={{ gap: space.lg, paddingHorizontal: space.lg }}>
      {items.length === 0 ? (
        <View style={styles.empty}>
          <Ionicons name="people-outline" size={32} color={colors.textMuted} />
          <Text style={type.title}>{t('feed.emptyTitle')}</Text>
          <Text style={[type.small, { textAlign: 'center' }]}>{t('feed.emptyBody')}</Text>
        </View>
      ) : null}

      {items.map((a) => (
        <FeedItem key={a.id} a={a} lang={i18n.language} />
      ))}
      {more ? <Button variant="secondary" label={t('feed.more')} onPress={loadMore} loading={loadingMore} /> : null}

      {suggested.length ? (
        <View style={{ gap: space.sm, marginTop: space.md }}>
          <Text style={type.label}>{t('feed.suggested')}</Text>
          {suggested.map((p) => (
            <View key={p.id} style={styles.person}>
              <Pressable style={styles.personInfo} onPress={() => router.push({ pathname: '/u/[username]', params: { username: p.username! } })} accessibilityRole="button">
                <Avatar url={p.avatar_url} name={p.display_name || p.username} size={40} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.name} numberOfLines={1}>{p.display_name || `@${p.username}`}</Text>
                  <Text style={type.small} numberOfLines={1}>@{p.username} · {t('feed.followers', { count: p.followers_count })}</Text>
                </View>
              </Pressable>
              <Pressable
                testID={`suggest-follow-${p.username}`}
                onPress={() => follow(p.id)}
                disabled={Boolean(followed[p.id])}
                style={[styles.followBtn, followed[p.id] && styles.followBtnOn]}
                accessibilityRole="button"
              >
                <Text style={[styles.followText, followed[p.id] && { color: colors.text }]}>
                  {followed[p.id] === 'following' ? t('profile.unfollow') : followed[p.id] === 'requested' ? t('profile.requested') : p.is_private ? t('feed.request') : t('profile.follow')}
                </Text>
              </Pressable>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function FeedItem({ a, lang }: { a: Activity; lang: string }) {
  const { t } = useTranslation();
  const who = a.actor?.display_name || (a.actor?.username ? `@${a.actor.username}` : '');
  const action = (() => {
    switch (a.verb) {
      case 'logged':
        return a.meta.excerpt ? t('feed.reviewed') : a.meta.is_relisten ? t('feed.relistened') : t('feed.listened');
      case 'rated':
        return a.meta.excerpt ? t('feed.reviewed') : t('feed.rated');
      case 'created_collection':
        return t('feed.createdCollection', { title: a.meta.title ?? '' });
      case 'added_to_collection':
        return t('feed.addedToCollection', { title: a.meta.title ?? '' });
      case 'added_to_shelf':
        return t('feed.addedToShelf', { format: a.meta.format ? t(`shelf2.formats.${a.meta.format}`) : '' });
      case 'added_to_wishlist':
        return t('feed.wishlist', { format: a.meta.format ? t(`shelf2.formats.${a.meta.format}`) : '' });
      case 'followed':
        return t('feed.followed', { username: a.target?.username ?? '' });
    }
  })();

  function open() {
    if (a.meta.review_id) return router.push({ pathname: '/review/[id]', params: { id: a.meta.review_id } });
    if (a.verb === 'created_collection' || a.verb === 'added_to_collection') return router.push({ pathname: '/collection/[id]', params: { id: a.subject_id } });
    if (a.verb === 'followed' && a.target?.username) return router.push({ pathname: '/u/[username]', params: { username: a.target.username } });
    if (a.album) return router.push({ pathname: '/album/[id]', params: { id: a.album.id } });
  }

  return (
    <Pressable onPress={open} style={styles.item} accessibilityRole="button" testID={`feed-${a.id}`}>
      <View style={styles.itemHead}>
        <Pressable onPress={() => a.actor?.username && router.push({ pathname: '/u/[username]', params: { username: a.actor.username } })} hitSlop={6}>
          <Avatar url={a.actor?.avatar_url} name={who} size={34} />
        </Pressable>
        <Text style={styles.headText} numberOfLines={2}>
          <Text style={styles.name}>{who}</Text> {action}
        </Text>
        <Text style={type.small}>{timeAgo(a.created_at, lang)}</Text>
      </View>
      {a.album ? (
        <View style={styles.albumRow}>
          <Cover uri={a.album.cover_thumb_url ?? a.album.cover_url} size={64} />
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={styles.albumTitle} numberOfLines={1}>{a.album.title}</Text>
            <Text style={type.small} numberOfLines={1}>{a.album.artist_credit}</Text>
            {a.meta.rating ? <Stars value={a.meta.rating} size={14} /> : null}
          </View>
        </View>
      ) : null}
      {a.meta.excerpt ? <Text style={styles.excerpt} numberOfLines={4}>{a.meta.excerpt}</Text> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  empty: { alignItems: 'center', gap: space.sm, paddingVertical: space.xl, paddingHorizontal: space.lg },
  item: { gap: space.sm, paddingBottom: space.lg, borderBottomWidth: 1, borderBottomColor: colors.border },
  itemHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  headText: { flex: 1, color: colors.textMuted, fontSize: 14, lineHeight: 19 },
  name: { color: colors.text, fontWeight: '700', fontSize: 14 },
  albumRow: { flexDirection: 'row', gap: space.md, alignItems: 'center', marginLeft: 42 },
  albumTitle: { color: colors.text, fontWeight: '600', fontSize: 15 },
  excerpt: { marginLeft: 42, color: colors.text, fontSize: 15, lineHeight: 21 },
  person: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  personInfo: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md },
  followBtn: { minHeight: 34, paddingHorizontal: space.md, borderRadius: radius.pill, backgroundColor: colors.accent, justifyContent: 'center' },
  followBtnOn: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.border },
  followText: { color: colors.accentText, fontWeight: '700', fontSize: 13 },
});

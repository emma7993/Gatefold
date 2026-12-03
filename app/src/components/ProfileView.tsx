import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useAuth } from '@/auth/AuthProvider';
import { Avatar } from '@/components/Avatar';
import { CollectionCard, type CollectionRow } from '@/components/CollectionCard';
import { Cover } from '@/components/Cover';
import { DiaryList, type DiaryRow } from '@/components/DiaryList';
import { ActionSheet, ReportSheet } from '@/components/ReportSheet';
import { ReviewCard, type ReviewRow } from '@/components/ReviewCard';
import { Spread } from '@/components/Spread';
import { Button, EmptyState } from '@/components/ui';
import { confirmAction } from '@/lib/confirm';
import { friendlyError } from '@/lib/errors';
import { publicUrl } from '@/lib/shareCard';
import { supabase } from '@/lib/supabase';
import type { Album, FollowState, Profile } from '@/lib/types';
import { colors, radius, space, type } from '@/theme';

type Favorite = { position: number; album: Album | null };
type Tab = 'diary' | 'reviews' | 'collections' | 'shelf';
type ShelfRow = { id: string; format: string; album: { id: string; title: string; artist_credit: string; cover_thumb_url: string | null; cover_url: string | null } | null };

export function ProfileView({ username }: { username: string }) {
  const { t } = useTranslation();
  const { session, signOut } = useAuth();
  const me = session?.user.id;

  const [profile, setProfile] = useState<Profile | null>(null);
  const [missing, setMissing] = useState(false);
  const [follow, setFollow] = useState<FollowState>('none');
  const [favorites, setFavorites] = useState<Favorite[]>([]);
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [tab, setTab] = useState<Tab>('diary');
  const [diary, setDiary] = useState<DiaryRow[]>([]);
  const [reviews, setReviews] = useState<ReviewRow[]>([]);
  const [liked, setLiked] = useState<Set<string>>(new Set());
  const [albumsTotal, setAlbumsTotal] = useState(0);
  const [thisYear, setThisYear] = useState(0);
  const [collections, setCollections] = useState<CollectionRow[]>([]);
  const [shelf, setShelf] = useState<ShelfRow[]>([]);

  const load = useCallback(async () => {
    const { data: p } = await supabase.from('profiles').select('*').eq('username', username.toLowerCase()).maybeSingle<Profile>();
    if (!p) {
      setMissing(true);
      return;
    }
    setProfile(p);

    if (p.id === me) setFollow('self');
    else if (me) {
      const [{ count: following }, { count: requested }] = await Promise.all([
        supabase.from('follows').select('*', { count: 'exact', head: true }).eq('follower_id', me).eq('followee_id', p.id),
        supabase.from('follow_requests').select('*', { count: 'exact', head: true }).eq('requester_id', me).eq('target_id', p.id),
      ]);
      setFollow(following ? 'following' : requested ? 'requested' : 'none');
    }

    // RLS returns nothing when the content is private and we don't follow.
    const { data: favs } = await supabase
      .from('profile_favorites')
      .select('position, album:albums(id, mbid, title, artist_credit, release_date, cover_url, cover_thumb_url)')
      .eq('user_id', p.id)
      .order('position')
      .returns<Favorite[]>();
    setFavorites(favs ?? []);

    // Diary + reviews (RLS returns nothing for private accounts we don't follow).
    const [{ data: listens }, { data: revs }] = await Promise.all([
      supabase
        .from('listens')
        .select('id, listened_on, is_relisten, rating, listened_via, album:albums(id, title, artist_credit, cover_thumb_url, cover_url), reviews(id)')
        .eq('user_id', p.id)
        .order('listened_on', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(200)
        .returns<DiaryRow[]>(),
      supabase
        .from('reviews')
        .select('id, body, likes_count, comments_count, created_at, album:albums(id, title, artist_credit, cover_thumb_url, cover_url), listen:listens(rating, listened_on, is_relisten)')
        .eq('user_id', p.id)
        .order('created_at', { ascending: false })
        .limit(50)
        .returns<ReviewRow[]>(),
    ]);
    setDiary(listens ?? []);

    // Collections (others don't list "solo con enlace" ones) and the shelf.
    let colQuery = supabase
      .from('collections')
      .select('id, title, kind, visibility, items_count, collection_albums(album:albums(cover_thumb_url, cover_url))')
      .eq('owner_id', p.id)
      .order('kind', { ascending: false })
      .order('updated_at', { ascending: false })
      .order('position', { referencedTable: 'collection_albums' })
      .limit(4, { referencedTable: 'collection_albums' });
    if (p.id !== me) colQuery = colQuery.eq('visibility', 'public');
    const [{ data: cols }, { data: shelfRows }] = await Promise.all([
      colQuery.returns<CollectionRow[]>(),
      supabase
        .from('shelf_items')
        .select('id, format, album:albums(id, title, artist_credit, cover_thumb_url, cover_url)')
        .eq('user_id', p.id)
        .eq('status', 'owned')
        .order('created_at', { ascending: false })
        .returns<ShelfRow[]>(),
    ]);
    setCollections(cols ?? []);
    setShelf(shelfRows ?? []);
    setReviews(revs ?? []);
    setAlbumsTotal(new Set((listens ?? []).map((l) => l.album?.id)).size);
    const year = String(new Date().getFullYear());
    setThisYear((listens ?? []).filter((l) => l.listened_on.startsWith(year)).length);
    if (me && revs?.length) {
      const { data: likes } = await supabase.from('review_likes').select('review_id').eq('user_id', me).in('review_id', revs.map((r) => r.id));
      setLiked(new Set((likes ?? []).map((l) => l.review_id)));
    }
  }, [username, me]);

  // Refresh when coming back (after logging a listen or editing the Top 4).
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  async function toggleLike(reviewId: string) {
    if (!me) return;
    const isLiked = liked.has(reviewId);
    setLiked((prev) => {
      const next = new Set(prev);
      if (isLiked) next.delete(reviewId);
      else next.add(reviewId);
      return next;
    });
    setReviews((prev) => prev.map((r) => (r.id === reviewId ? { ...r, likes_count: r.likes_count + (isLiked ? -1 : 1) } : r)));
    const { error } = isLiked
      ? await supabase.from('review_likes').delete().eq('user_id', me).eq('review_id', reviewId)
      : await supabase.from('review_likes').insert({ user_id: me, review_id: reviewId });
    if (error) load();
  }

  async function toggleFollow() {
    if (!profile || !me) return;
    setBusy(true);
    try {
      if (follow === 'none') {
        const { data, error } = await supabase.rpc('follow_user', { target: profile.id });
        if (error) throw error;
        setFollow(data === 'following' ? 'following' : 'requested');
      } else if (follow === 'following') {
        const { error } = await supabase.from('follows').delete().eq('follower_id', me).eq('followee_id', profile.id);
        if (error) throw error;
        setFollow('none');
      } else if (follow === 'requested') {
        const { error } = await supabase.from('follow_requests').delete().eq('requester_id', me).eq('target_id', profile.id);
        if (error) throw error;
        setFollow('none');
      }
      await load();
    } catch (e) {
      Alert.alert(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  if (missing) return <EmptyState title={t('profile.notFound')} />;
  if (!profile) return <ActivityIndicator color={colors.accent} style={{ marginTop: space.xxl }} />;

  const canSeeContent = follow === 'self' || follow === 'following' || !profile.is_private;
  const shareUrl = publicUrl(`/u/${profile.username}`);

  const top4 = (
    <View style={{ gap: space.sm }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={type.label}>{t('profile.top4')}</Text>
        <View style={{ flexDirection: 'row', gap: space.lg }}>
          {favorites.length ? (
            <Pressable testID="share-top4" onPress={() => router.push({ pathname: '/share-card', params: { kind: 'top4', id: profile.username } })} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('share.action')}>
              <Ionicons name="share-outline" size={16} color={colors.accent} />
            </Pressable>
          ) : null}
          {follow === 'self' ? (
            <Pressable onPress={() => router.push('/top4')} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('top4.edit')}>
              <Ionicons name="create-outline" size={16} color={colors.accent} />
            </Pressable>
          ) : null}
        </View>
      </View>
      <View style={styles.top4}>
        {[1, 2, 3, 4].map((pos) => {
          const album = favorites.find((f) => f.position === pos)?.album;
          return (
            <Pressable
              key={pos}
              style={styles.cover}
              onPress={() => (album ? router.push({ pathname: '/album/[id]', params: { id: album.id } }) : follow === 'self' ? router.push('/top4') : undefined)}
              accessibilityRole="button"
              accessibilityLabel={album ? `${album.title} — ${album.artist_credit}` : t('top4.edit')}
            >
              {album?.cover_thumb_url || album?.cover_url ? (
                <Image source={{ uri: album.cover_thumb_url ?? album.cover_url ?? undefined }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />
              ) : (
                <Ionicons name={follow === 'self' ? 'add' : 'disc-outline'} size={18} color={colors.textFaint} />
              )}
            </Pressable>
          );
        })}
      </View>
      {favorites.length === 0 ? <Text style={[type.small, { fontSize: 12 }]}>{follow === 'self' ? t('profile.top4EmptyMine') : t('profile.top4Empty')}</Text> : null}
    </View>
  );

  return (
    <View style={{ gap: space.lg }}>
      <Spread
        key={profile.id}
        left={
          <View style={{ gap: space.sm }}>
            <Avatar url={profile.avatar_url} name={profile.display_name || profile.username} size={60} />
            <View style={{ gap: 2 }}>
              <Text style={[type.title, { fontSize: 19 }]} numberOfLines={2}>
                {profile.display_name || profile.username}
              </Text>
              <View style={styles.handleRow}>
                <Text style={type.small} numberOfLines={1}>
                  @{profile.username}
                </Text>
                {profile.is_private ? <Ionicons name="lock-closed" size={12} color={colors.textMuted} /> : null}
                {profile.role === 'curator' ? <Ionicons name="checkmark-circle" size={14} color={colors.accent} /> : null}
              </View>
            </View>
            <View style={{ gap: 2 }}>
              <Count value={profile.followers_count} label={t('profile.followers')} onPress={canSeeContent ? () => router.push({ pathname: '/follows', params: { username: profile.username, tab: 'followers' } }) : undefined} />
              <Count value={profile.following_count} label={t('profile.following')} onPress={canSeeContent ? () => router.push({ pathname: '/follows', params: { username: profile.username, tab: 'following' } }) : undefined} />
              {canSeeContent ? <Text style={type.small}>{t('diary.albumsTotal', { count: albumsTotal })} · {t('diary.thisYear', { count: thisYear })}</Text> : null}
            </View>
          </View>
        }
        right={
          canSeeContent ? (
            top4
          ) : (
            <View style={styles.privateMini}>
              <Ionicons name="lock-closed-outline" size={26} color={colors.textMuted} />
              <Text style={[type.small, { textAlign: 'center' }]}>{t('profile.privateTitle')}</Text>
            </View>
          )
        }
      />

      {profile.bio ? <Text style={[type.body, { color: colors.textMuted }]}>{profile.bio}</Text> : null}

      <View style={styles.actions}>
        <View style={{ flex: 1 }}>
          {follow === 'self' ? (
            <Button variant="secondary" label={t('profile.editProfile')} onPress={() => router.push('/settings')} />
          ) : (
            <Button
              variant={follow === 'none' ? 'primary' : 'secondary'}
              label={follow === 'following' ? t('profile.unfollow') : follow === 'requested' ? t('profile.requested') : t('profile.follow')}
              onPress={toggleFollow}
              loading={busy}
            />
          )}
        </View>
        {follow === 'self' ? (
          <Pressable
            testID="open-settings"
            accessibilityRole="button"
            accessibilityLabel={t('settings.title')}
            onPress={() => router.push('/settings')}
            style={styles.shareButton}
          >
            <Ionicons name="settings-outline" size={20} color={colors.text} />
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('profile.share')}
          onPress={() => Share.share({ message: shareUrl, url: shareUrl })}
          style={styles.shareButton}
        >
          <Ionicons name="share-outline" size={20} color={colors.text} />
        </Pressable>
        {follow !== 'self' && me ? (
          <Pressable testID="profile-more" accessibilityRole="button" accessibilityLabel={t('report.more')} onPress={() => setMenu(true)} style={styles.shareButton}>
            <Ionicons name="ellipsis-horizontal" size={20} color={colors.text} />
          </Pressable>
        ) : null}
      </View>
      <ActionSheet
        visible={menu}
        onClose={() => setMenu(false)}
        actions={[
          { label: t('report.title.profile'), icon: 'flag-outline', onPress: () => setReporting(true), testID: 'action-report' },
          {
            label: t('block.block', { username: profile.username }),
            icon: 'ban-outline',
            danger: true,
            testID: 'action-block',
            onPress: () =>
              confirmAction(
                t('block.confirm', { username: profile.username }),
                async () => {
                  const { error } = await supabase.from('blocks').insert({ blocker_id: me, blocked_id: profile.id });
                  if (error && error.code !== '23505') return Alert.alert(friendlyError(error));
                  if (router.canGoBack()) router.back();
                  else router.replace('/');
                },
                t('block.yes'),
                t('common.cancel'),
                t('block.explain'),
              ),
          },
        ]}
      />
      <ReportSheet target={reporting ? { type: 'profile', id: profile.id } : null} onClose={() => setReporting(false)} />

      {canSeeContent ? (
        <View>
          <View style={styles.tabs} accessibilityRole="tablist">
            {(['diary', 'reviews', 'collections', 'shelf'] as const).map((key) => (
              <Pressable
                key={key}
                testID={`profile-tab-${key}`}
                onPress={() => setTab(key)}
                accessibilityRole="tab"
                accessibilityState={{ selected: tab === key }}
                style={[styles.tab, tab === key && styles.tabActive]}
              >
                <Text style={[styles.tabText, tab === key && { color: colors.text }]}>{t(`profile.${key}`)}</Text>
              </Pressable>
            ))}
          </View>
          {tab === 'diary' ? (
            diary.length ? <DiaryList rows={diary} /> : <Text style={[type.small, styles.tabEmpty]}>{follow === 'self' ? t('diary.emptyMine') : t('diary.empty')}</Text>
          ) : tab === 'reviews' ? (
            reviews.length ? (
              reviews.map((r) => <ReviewCard key={r.id} review={r} liked={liked.has(r.id)} onToggleLike={me ? () => toggleLike(r.id) : undefined} showAlbum showAuthor={false} />)
            ) : (
              <Text style={[type.small, styles.tabEmpty]}>{t('reviews.empty')}</Text>
            )
          ) : tab === 'collections' ? (
            collections.length ? (
              collections.map((c) => <CollectionCard key={c.id} c={c} />)
            ) : (
              <Text style={[type.small, styles.tabEmpty]}>{follow === 'self' ? t('collection.noneMine') : t('collection.none')}</Text>
            )
          ) : shelf.length ? (
            <View style={styles.shelfGrid}>
              {shelf.map((it) =>
                it.album ? (
                  <Pressable
                    key={it.id}
                    style={styles.shelfTile}
                    onPress={() => router.push({ pathname: '/album/[id]', params: { id: it.album!.id } })}
                    accessibilityRole="button"
                    accessibilityLabel={`${it.album.title}, ${t(`shelf2.formats.${it.format}`)}`}
                  >
                    <View style={{ width: '100%', aspectRatio: 1 }}>
                      <Cover uri={it.album.cover_thumb_url ?? it.album.cover_url} size={200} style={{ width: '100%', height: '100%' }} />
                      <Text style={styles.formatBadge}>{t(`shelf2.formats.${it.format}`)}</Text>
                    </View>
                    <Text style={styles.shelfTitle} numberOfLines={1}>
                      {it.album.title}
                    </Text>
                  </Pressable>
                ) : null,
              )}
            </View>
          ) : (
            <Text style={[type.small, styles.tabEmpty]}>{follow === 'self' ? t('shelf2.emptyMine') : t('shelf2.empty')}</Text>
          )}
        </View>
      ) : (
        <View style={styles.privateBox}>
          <Text style={type.title}>{t('profile.privateTitle')}</Text>
          <Text style={[type.small, { textAlign: 'center' }]}>{t('profile.privateBody')}</Text>
        </View>
      )}
      {follow === 'self' ? (
        <Pressable
          testID="profile-sign-out"
          // Guests first see the warning (and "Conectar con Google") in Ajustes.
          onPress={() => (session?.user.is_anonymous ? router.push('/settings') : signOut())}
          style={styles.signOutRow}
          accessibilityRole="button"
        >
          <Ionicons name="log-out-outline" size={18} color={colors.textMuted} />
          <Text style={type.small}>{t('settings.signOut')}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function Count({ value, label, onPress }: { value: number; label: string; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} hitSlop={4} accessibilityRole={onPress ? 'button' : undefined}>
      <Text style={type.small}>
        <Text style={{ color: colors.text, fontWeight: '700' }}>{value}</Text> {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  handleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  top4: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  cover: {
    width: '47%',
    aspectRatio: 1,
    borderRadius: 3,
    backgroundColor: colors.sleeve,
    borderWidth: 1,
    borderColor: colors.innerLine,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  actions: { flexDirection: 'row', gap: space.sm, alignItems: 'center' },
  shareButton: {
    width: 52,
    height: 52,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabs: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: colors.border },
  signOutRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, alignSelf: 'center', minHeight: 44, paddingTop: space.lg },
  tab: { flex: 1, alignItems: 'center', paddingVertical: space.md, minHeight: 44, borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabActive: { borderBottomColor: colors.accent },
  tabText: { color: colors.textMuted, fontWeight: '600', fontSize: 13 },
  tabEmpty: { paddingVertical: space.xl, textAlign: 'center' },
  shelfGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md, paddingTop: space.lg },
  shelfTile: { width: '30%', flexGrow: 1, maxWidth: '32%', gap: 4 },
  shelfTitle: { color: colors.text, fontSize: 13, fontWeight: '600' },
  formatBadge: {
    position: 'absolute',
    right: 4,
    bottom: 4,
    backgroundColor: colors.bg,
    color: colors.text,
    fontSize: 10,
    fontWeight: '700',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    overflow: 'hidden',
  },
  sectionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: space.lg,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  privateMini: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.sm, minHeight: 140 },
  privateBox: {
    alignItems: 'center',
    gap: space.sm,
    padding: space.xl,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
});

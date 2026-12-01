import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useAuth } from '@/auth/AuthProvider';
import { Avatar } from '@/components/Avatar';
import { Spread } from '@/components/Spread';
import { Button, EmptyState } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import type { Album, FollowState, Profile } from '@/lib/types';
import { colors, radius, space, type } from '@/theme';

type Favorite = { position: number; album: Album | null };

export function ProfileView({ username }: { username: string }) {
  const { t } = useTranslation();
  const { session } = useAuth();
  const me = session?.user.id;

  const [profile, setProfile] = useState<Profile | null>(null);
  const [missing, setMissing] = useState(false);
  const [follow, setFollow] = useState<FollowState>('none');
  const [favorites, setFavorites] = useState<Favorite[]>([]);
  const [busy, setBusy] = useState(false);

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
  }, [username, me]);

  useEffect(() => {
    load();
  }, [load]);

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
  const shareUrl = `https://gatefold.app/u/${profile.username}`;

  const top4 = (
    <View style={{ gap: space.sm }}>
      <Text style={type.label}>{t('profile.top4')}</Text>
      <View style={styles.top4}>
        {[1, 2, 3, 4].map((pos) => {
          const album = favorites.find((f) => f.position === pos)?.album;
          return (
            <View key={pos} style={styles.cover} accessibilityLabel={album ? `${album.title} — ${album.artist_credit}` : undefined}>
              {album?.cover_thumb_url || album?.cover_url ? (
                <Image source={{ uri: album.cover_thumb_url ?? album.cover_url ?? undefined }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />
              ) : (
                <Ionicons name="disc-outline" size={18} color={colors.textFaint} />
              )}
            </View>
          );
        })}
      </View>
      {favorites.length === 0 ? <Text style={[type.small, { fontSize: 12 }]}>{t('profile.top4Empty')}</Text> : null}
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
              <Count value={profile.followers_count} label={t('profile.followers')} />
              <Count value={profile.following_count} label={t('profile.following')} />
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
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('profile.share')}
          onPress={() => Share.share({ message: shareUrl, url: shareUrl })}
          style={styles.shareButton}
        >
          <Ionicons name="share-outline" size={20} color={colors.text} />
        </Pressable>
      </View>

      {canSeeContent ? (
        <View style={styles.sections}>
          {(['diary', 'reviews', 'collections', 'shelf'] as const).map((key) => (
            <View key={key} style={styles.sectionRow}>
              <Text style={type.body}>{t(`profile.${key}`)}</Text>
              <Text style={type.small}>{t('common.soon')}</Text>
            </View>
          ))}
        </View>
      ) : (
        <View style={styles.privateBox}>
          <Text style={type.title}>{t('profile.privateTitle')}</Text>
          <Text style={[type.small, { textAlign: 'center' }]}>{t('profile.privateBody')}</Text>
        </View>
      )}
    </View>
  );
}

function Count({ value, label }: { value: number; label: string }) {
  return (
    <Text style={type.small}>
      <Text style={{ color: colors.text, fontWeight: '700' }}>{value}</Text> {label}
    </Text>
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
  sections: { borderTopWidth: 1, borderColor: colors.border },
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

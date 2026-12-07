import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useAuth } from '@/auth/AuthProvider';
import { Cover } from '@/components/Cover';
import { MentionText } from '@/components/Mentions';
import { PostSocial } from '@/components/PostSocial';
import { Button, EmptyState } from '@/components/ui';
import { albumsInOrder, formatDay, isPublished, POST_SELECT, type Post, type PostAlbum } from '@/lib/news';
import { openExternal } from '@/lib/platforms';
import { supabase } from '@/lib/supabase';
import { colors, radius, space, type } from '@/theme';

export default function PostPage() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { profile } = useAuth();
  const isTeam = profile?.role === 'staff' || profile?.role === 'curator';
  const [post, setPost] = useState<Post | null | undefined>(undefined);
  const [albums, setAlbums] = useState<PostAlbum[]>([]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      supabase
        .from('posts')
        .select(POST_SELECT)
        .eq('id', id)
        .maybeSingle<Post>()
        .then(async ({ data }) => {
          const list = data ? await albumsInOrder(data.album_ids) : [];
          if (!active) return;
          setAlbums(list);
          setPost(data ?? null);
        });
      return () => {
        active = false;
      };
    }, [id]),
  );

  const header = (
    <Stack.Screen
      options={{
        headerRight: () =>
          isTeam && post ? (
            <Pressable testID="post-edit" onPress={() => router.push({ pathname: '/post-edit', params: { id: post.id } })} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('news.edit')}>
              <Ionicons name="create-outline" size={22} color={colors.text} />
            </Pressable>
          ) : null,
      }}
    />
  );

  if (post === undefined) return <View style={styles.center}>{header}<ActivityIndicator color={colors.accent} /></View>;
  if (post === null) return <View style={styles.center}>{header}<EmptyState title={t('news.notFound')} /></View>;

  const cover = post.cover_url ?? (post.kind !== 'list' ? (albums[0]?.cover_url ?? null) : null);
  const paragraphs = post.body.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const ranked = post.kind === 'list';

  return (
    <ScrollView style={{ backgroundColor: colors.bg }} contentContainerStyle={styles.page}>
      {header}
      {cover ? <Image source={{ uri: cover }} style={styles.cover} contentFit="cover" transition={150} /> : null}

      <View style={{ gap: space.sm }}>
        <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center', flexWrap: 'wrap' }}>
          {!isPublished(post) ? <Text style={styles.draft}>{t('news.draft')}</Text> : null}
          <Text style={styles.kind}>{t(`news.kinds.${post.kind}`)}</Text>
        </View>
        <Text style={type.display}>{post.title}</Text>
        {post.dek ? <Text style={styles.dek}>{post.dek}</Text> : null}
        <Text style={type.small}>
          {[post.author?.display_name || (post.author?.username ? `@${post.author.username}` : null) || 'Gatefold', post.published_at ? formatDay(post.published_at) : null]
            .filter(Boolean)
            .join(' · ')}
        </Text>
      </View>

      {post.kind === 'event' && (post.event_starts_at || post.event_place || post.event_url) ? (
        <View style={styles.eventBox} testID="post-event">
          {post.event_starts_at ? (
            <View style={styles.eventRow}>
              <Ionicons name="calendar-outline" size={18} color={colors.accent} />
              <Text style={type.body}>{formatDay(post.event_starts_at, true)}</Text>
            </View>
          ) : null}
          {post.event_place ? (
            <View style={styles.eventRow}>
              <Ionicons name="location-outline" size={18} color={colors.accent} />
              <Text style={type.body}>{post.event_place}</Text>
            </View>
          ) : null}
          {post.event_url ? <Button variant="secondary" label={t('news.eventMore')} onPress={() => openExternal(post.event_url!)} /> : null}
        </View>
      ) : null}

      {paragraphs.length ? (
        <View style={{ gap: space.md }}>
          {paragraphs.map((p, i) => (
            <MentionText key={i} text={p} style={styles.body} />
          ))}
        </View>
      ) : null}

      {albums.length ? (
        <View style={{ gap: space.sm }}>
          <Text style={type.label}>{ranked ? t('news.ranking') : t('news.records', { count: albums.length })}</Text>
          {albums.map((a, i) => (
            <Pressable
              key={a.id}
              testID={`post-album-${i + 1}`}
              onPress={() => router.push({ pathname: '/album/[id]', params: { id: a.id } })}
              style={({ pressed }) => [styles.albumRow, pressed && { opacity: 0.7 }]}
              accessibilityRole="button"
              accessibilityLabel={`${ranked ? `${i + 1}. ` : ''}${a.title} — ${a.artist_credit}`}
            >
              {ranked ? <Text style={styles.rank}>{i + 1}</Text> : null}
              <Cover uri={a.cover_thumb_url ?? a.cover_url} size={64} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.albumTitle} numberOfLines={2}>
                  {a.title}
                </Text>
                <Text style={type.small} numberOfLines={1}>
                  {[a.artist_credit, a.release_date?.slice(0, 4)].filter(Boolean).join(' · ')}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textFaint} />
            </Pressable>
          ))}
        </View>
      ) : null}

      <PostSocial postId={post.id} likesCount={post.likes_count} published={isPublished(post)} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' },
  page: { padding: space.lg, gap: space.xl, paddingBottom: space.xxl * 3, maxWidth: 720, width: '100%', alignSelf: 'center' },
  cover: { width: '100%', aspectRatio: 16 / 10, borderRadius: radius.md },
  kind: { color: colors.accent, fontSize: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.8 },
  draft: { color: colors.accentText, backgroundColor: colors.star, fontSize: 11, fontWeight: '800', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, overflow: 'hidden' },
  dek: { color: colors.textMuted, fontSize: 18, lineHeight: 25 },
  body: { color: colors.text, fontSize: 17, lineHeight: 27 },
  eventBox: { backgroundColor: colors.inner, borderColor: colors.innerLine, borderWidth: 1, borderRadius: radius.md, padding: space.lg, gap: space.md },
  eventRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  albumRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 6 },
  rank: { color: colors.textMuted, fontSize: 20, fontWeight: '800', width: 32, textAlign: 'right' },
  albumTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
});

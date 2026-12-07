import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useAuth } from '@/auth/AuthProvider';
import { Cover } from '@/components/Cover';
import { EmptyState, Screen } from '@/components/ui';
import { albumsInOrder, formatDay, isPublished, POST_KINDS, POST_SELECT, postCover, type Post, type PostAlbum, type PostKind } from '@/lib/news';
import { supabase } from '@/lib/supabase';
import { colors, radius, space, type } from '@/theme';

// Noticias: articles, ranked lists, events and news written by the team.
export default function News() {
  const { t } = useTranslation();
  const { profile } = useAuth();
  const isTeam = profile?.role === 'staff' || profile?.role === 'curator';
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [albums, setAlbums] = useState<Map<string, PostAlbum>>(new Map());
  const [filter, setFilter] = useState<PostKind | 'all'>('all');

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('posts')
      .select(POST_SELECT)
      .order('published_at', { ascending: false, nullsFirst: true })
      .limit(60)
      .returns<Post[]>();
    const list = data ?? [];
    // Covers for posts without their own image, plus the mosaic for lists.
    const ids = [...new Set(list.flatMap((p) => p.album_ids.slice(0, 4)))];
    const found = await albumsInOrder(ids);
    setAlbums(new Map(found.map((a) => [a.id, a])));
    setPosts(list);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const shown = (posts ?? []).filter((p) => filter === 'all' || p.kind === filter);
  const [hero, ...rest] = shown;

  return (
    <Screen style={{ paddingBottom: 0, gap: space.md }}>
      <View style={styles.head}>
        <Text style={type.display}>{t('news.title')}</Text>
        {isTeam ? (
          <Pressable testID="news-write" onPress={() => router.push('/post-edit')} style={styles.write} accessibilityRole="button">
            <Ionicons name="create-outline" size={18} color={colors.accentText} />
            <Text style={styles.writeText}>{t('news.write')}</Text>
          </Pressable>
        ) : null}
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, flexShrink: 0, minHeight: 40 }} contentContainerStyle={{ gap: space.sm, alignItems: 'center' }}>
        {(['all', ...POST_KINDS] as const).map((k) => (
          <Pressable key={k} testID={`news-filter-${k}`} onPress={() => setFilter(k)} style={[styles.chip, filter === k && styles.chipOn]} accessibilityRole="tab" accessibilityState={{ selected: filter === k }}>
            <Text style={[styles.chipText, filter === k && { color: colors.accentText }]}>{t(`news.filters.${k}`)}</Text>
          </Pressable>
        ))}
      </ScrollView>

      {posts === null ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: space.xl }} />
      ) : !shown.length ? (
        <EmptyState title={t('news.emptyTitle')} body={isTeam ? t('news.emptyTeam') : t('news.empty')} />
      ) : (
        <ScrollView contentContainerStyle={{ gap: space.lg, paddingBottom: space.xxl * 2 }}>
          <PostCard post={hero} albums={albums} big />
          {rest.map((p) => (
            <PostCard key={p.id} post={p} albums={albums} />
          ))}
        </ScrollView>
      )}
    </Screen>
  );
}

function PostCard({ post, albums, big }: { post: Post; albums: Map<string, PostAlbum>; big?: boolean }) {
  const { t } = useTranslation();
  const cover = postCover(post, albums);
  const mosaic = post.kind === 'list' && !post.cover_url ? post.album_ids.slice(0, 4).map((id) => albums.get(id)).filter((a): a is PostAlbum => Boolean(a)) : [];
  const draft = !isPublished(post);
  const meta = [
    t(`news.kinds.${post.kind}`),
    post.kind === 'event' && post.event_starts_at ? formatDay(post.event_starts_at) : post.published_at ? formatDay(post.published_at) : null,
    post.kind === 'list' && post.album_ids.length ? t('news.records', { count: post.album_ids.length }) : null,
  ].filter(Boolean);
  const social = [post.likes_count ? `♥ ${post.likes_count}` : null, post.comments_count ? t('reviews.comments', { count: post.comments_count }) : null].filter(Boolean);

  const image =
    mosaic.length === 4 ? (
      <View style={[styles.mosaic, big ? styles.imageBig : styles.imageSmall]}>
        {mosaic.map((a) => (
          <View key={a.id} style={{ width: '50%', height: '50%' }}>
            <Cover uri={a.cover_thumb_url ?? a.cover_url} size={200} radius={0} style={{ width: '100%', height: '100%' }} />
          </View>
        ))}
      </View>
    ) : cover ? (
      <Image source={{ uri: cover }} style={[big ? styles.imageBig : styles.imageSmall, { backgroundColor: colors.surface }]} contentFit="cover" transition={150} />
    ) : (
      <View style={[big ? styles.imageBig : styles.imageSmall, styles.noImage]}>
        <Ionicons name={post.kind === 'event' ? 'calendar' : 'newspaper'} size={big ? 48 : 28} color={colors.textFaint} />
      </View>
    );

  return (
    <Pressable
      testID={`post-${post.id}`}
      onPress={() => router.push({ pathname: '/post/[id]', params: { id: post.id } })}
      style={({ pressed }) => [big ? styles.cardBig : styles.cardSmall, pressed && { opacity: 0.8 }]}
      accessibilityRole="button"
      accessibilityLabel={post.title}
    >
      {image}
      <View style={{ flex: 1, gap: 4 }}>
        <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center', flexWrap: 'wrap' }}>
          {draft ? <Text style={styles.draft}>{t('news.draft')}</Text> : null}
          <Text style={styles.meta}>{meta.join(' · ')}</Text>
        </View>
        <Text style={big ? styles.titleBig : styles.titleSmall} numberOfLines={big ? 3 : 2}>
          {post.title}
        </Text>
        {post.dek ? (
          <Text style={type.small} numberOfLines={big ? 3 : 2}>
            {post.dek}
          </Text>
        ) : null}
        {social.length ? <Text style={[type.small, { color: colors.textFaint }]}>{social.join(' · ')}</Text> : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  write: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.accent, paddingHorizontal: space.md, minHeight: 36, borderRadius: radius.pill },
  writeText: { color: colors.accentText, fontWeight: '700' },
  chip: { minHeight: 34, paddingHorizontal: space.lg, borderRadius: radius.pill, backgroundColor: colors.surfaceAlt, justifyContent: 'center' },
  chipOn: { backgroundColor: colors.accent },
  chipText: { color: colors.text, fontWeight: '600', fontSize: 13 },
  cardBig: { gap: space.md },
  cardSmall: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start' },
  imageBig: { width: '100%', aspectRatio: 16 / 10, borderRadius: radius.md, overflow: 'hidden' },
  imageSmall: { width: 104, height: 104, borderRadius: radius.sm, overflow: 'hidden' },
  mosaic: { flexDirection: 'row', flexWrap: 'wrap' },
  noImage: { backgroundColor: colors.inner, alignItems: 'center', justifyContent: 'center' },
  meta: { color: colors.accent, fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6 },
  draft: { color: colors.accentText, backgroundColor: colors.star, fontSize: 11, fontWeight: '800', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, overflow: 'hidden' },
  titleBig: { color: colors.text, fontSize: 26, fontWeight: '800', letterSpacing: -0.5 },
  titleSmall: { color: colors.text, fontSize: 17, fontWeight: '700' },
});

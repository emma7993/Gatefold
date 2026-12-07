import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Avatar } from '@/components/Avatar';
import { Cover } from '@/components/Cover';
import { MentionText } from '@/components/Mentions';
import { Stars } from '@/components/Stars';
import { colors, radius, space, type } from '@/theme';

export type ReviewRow = {
  id: string;
  body: string;
  likes_count: number;
  comments_count?: number;
  created_at: string;
  author?: { username: string | null; display_name: string | null; avatar_url: string | null } | null;
  album?: { id: string; title: string; artist_credit: string; cover_thumb_url: string | null; cover_url: string | null } | null;
  listen?: { rating: number | null; listened_on: string; is_relisten: boolean } | null;
};

const LONG = 280;

export function ReviewCard({
  review,
  liked,
  onToggleLike,
  showAlbum = false,
  showAuthor = true,
  full = false,
}: {
  review: ReviewRow;
  liked: boolean;
  onToggleLike?: () => void;
  showAlbum?: boolean;
  showAuthor?: boolean;
  full?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const long = !full && review.body.length > LONG;
  const body = long && !expanded ? `${review.body.slice(0, LONG).trimEnd()}…` : review.body;
  const date = new Date(review.listen?.listened_on ?? review.created_at).toLocaleDateString(i18n.language, { day: 'numeric', month: 'short', year: 'numeric' });

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        {showAlbum && review.album ? (
          <Pressable onPress={() => router.push({ pathname: '/album/[id]', params: { id: review.album!.id } })} accessibilityRole="button" accessibilityLabel={review.album.title}>
            <Cover uri={review.album.cover_thumb_url ?? review.album.cover_url} size={52} />
          </Pressable>
        ) : null}
        {showAuthor && review.author?.username ? (
          <Pressable
            onPress={() => router.push({ pathname: '/u/[username]', params: { username: review.author!.username! } })}
            style={styles.author}
            accessibilityRole="button"
          >
            <Avatar url={review.author.avatar_url} name={review.author.display_name || review.author.username} size={32} />
            <Text style={styles.authorName} numberOfLines={1}>
              {review.author.display_name || review.author.username}
            </Text>
          </Pressable>
        ) : null}
        {showAlbum && review.album ? (
          <View style={{ flex: 1 }}>
            <Text style={styles.albumTitle} numberOfLines={1}>
              {review.album.title}
            </Text>
            <Text style={type.small} numberOfLines={1}>
              {review.album.artist_credit}
            </Text>
          </View>
        ) : null}
      </View>

      <View style={styles.meta}>
        <Stars value={review.listen?.rating} />
        <Text style={type.small}>
          {date}
          {review.listen?.is_relisten ? ` · ↻ ${t('reviews.relisten')}` : ''}
        </Text>
      </View>

      <Pressable disabled={full} onPress={() => router.push({ pathname: '/review/[id]', params: { id: review.id } })} accessibilityRole={full ? undefined : 'button'}>
        <MentionText style={styles.body} text={body} />
      </Pressable>
      {long ? (
        <Pressable onPress={() => setExpanded(!expanded)} hitSlop={8} accessibilityRole="button">
          <Text style={{ color: colors.accent, fontWeight: '600' }}>{expanded ? t('reviews.less') : t('reviews.more')}</Text>
        </Pressable>
      ) : null}

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg }}>
      <Pressable
        onPress={onToggleLike}
        disabled={!onToggleLike}
        style={styles.like}
        accessibilityRole="button"
        accessibilityState={{ selected: liked }}
        accessibilityLabel={`${t('reviews.like')} (${review.likes_count})`}
      >
        <Ionicons name={liked ? 'heart' : 'heart-outline'} size={18} color={liked ? colors.accent : colors.textMuted} />
        <Text style={[type.small, liked && { color: colors.accent }]}>{review.likes_count}</Text>
      </Pressable>
      <Pressable
        testID={`comments-${review.id}`}
        onPress={() => router.push({ pathname: '/review/[id]', params: { id: review.id } })}
        disabled={full}
        style={styles.like}
        accessibilityRole="button"
        accessibilityLabel={t('reviews.comments', { count: review.comments_count ?? 0 })}
      >
        <Ionicons name="chatbubble-outline" size={17} color={colors.textMuted} />
        <Text style={type.small}>{review.comments_count ?? 0}</Text>
      </Pressable>
      <Pressable
        testID={`share-review-${review.id}`}
        onPress={() => router.push({ pathname: '/share-card', params: { kind: 'review', id: review.id } })}
        style={styles.like}
        accessibilityRole="button"
        accessibilityLabel={t('share.action')}
      >
        <Ionicons name="share-outline" size={18} color={colors.textMuted} />
      </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: space.sm, paddingVertical: space.lg, borderBottomWidth: 1, borderBottomColor: colors.border },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  author: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexShrink: 1 },
  authorName: { color: colors.text, fontWeight: '600', fontSize: 15 },
  albumTitle: { color: colors.text, fontWeight: '600', fontSize: 15 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  body: { color: colors.text, fontSize: 16, lineHeight: 23 },
  like: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', minHeight: 36, paddingRight: space.md },
});

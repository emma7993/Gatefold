import { Ionicons } from '@expo/vector-icons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useAuth } from '@/auth/AuthProvider';
import { Avatar } from '@/components/Avatar';
import { MentionSuggestions, MentionText } from '@/components/Mentions';
import { ReportSheet, type ReportTarget } from '@/components/ReportSheet';
import { ReviewCard, type ReviewRow } from '@/components/ReviewCard';
import { EmptyState, Screen } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { timeAgo, toggleReviewLike } from '@/lib/social';
import { supabase } from '@/lib/supabase';
import { colors, radius, space, type } from '@/theme';

type Comment = { id: string; body: string; created_at: string; user_id: string; author: { username: string | null; display_name: string | null; avatar_url: string | null } | null };
type Review = ReviewRow & { user_id: string };

// One review with its likes and comments.
export default function ReviewScreen() {
  const { t, i18n } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useAuth();
  const me = session?.user.id;
  const [review, setReview] = useState<Review | null>(null);
  const [missing, setMissing] = useState(false);
  const [liked, setLiked] = useState(false);
  const [comments, setComments] = useState<Comment[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reporting, setReporting] = useState<{ type: ReportTarget; id: string } | null>(null);

  const load = useCallback(async () => {
    const [{ data: r }, { data: cs }, { data: like }] = await Promise.all([
      supabase
        .from('reviews')
        .select('id, user_id, body, likes_count, comments_count, created_at, author:profiles!reviews_user_id_fkey(username, display_name, avatar_url), album:albums(id, title, artist_credit, cover_thumb_url, cover_url), listen:listens(rating, listened_on, is_relisten)')
        .eq('id', id)
        .maybeSingle<Review>(),
      supabase
        .from('review_comments')
        .select('id, body, created_at, user_id, author:profiles!review_comments_user_id_fkey(username, display_name, avatar_url)')
        .eq('review_id', id)
        .order('created_at')
        .returns<Comment[]>(),
      me ? supabase.from('review_likes').select('review_id').eq('review_id', id).eq('user_id', me).maybeSingle() : Promise.resolve({ data: null }),
    ]);
    if (!r) return setMissing(true);
    // Reviews saved without a diary entry: show the person's rating.
    if (!r.listen?.rating) {
      const { data: rating } = await supabase.from('ratings').select('value').eq('user_id', r.user_id).eq('album_id', r.album?.id ?? '').maybeSingle();
      if (rating) r.listen = { rating: rating.value, listened_on: r.created_at, is_relisten: false };
    }
    setReview(r);
    setComments(cs ?? []);
    setLiked(Boolean(like));
  }, [id, me]);

  useEffect(() => {
    load();
  }, [load]);

  async function like() {
    if (!me || !review) return;
    const next = !liked;
    setLiked(next);
    setReview({ ...review, likes_count: review.likes_count + (next ? 1 : -1) });
    const { error: e } = await toggleReviewLike(me, review.id, next);
    if (e) {
      setLiked(!next);
      setReview(review);
    }
  }

  async function send() {
    const body = draft.trim();
    if (!me || !body) return;
    setSending(true);
    setError(null);
    const { data, error: e } = await supabase
      .from('review_comments')
      .insert({ review_id: id, user_id: me, body })
      .select('id, body, created_at, user_id, author:profiles!review_comments_user_id_fkey(username, display_name, avatar_url)')
      .single<Comment>();
    setSending(false);
    if (e) return setError(friendlyError(e));
    setComments((c) => [...c, data]);
    setReview((r) => r && { ...r, comments_count: (r.comments_count ?? 0) + 1 });
    setDraft('');
  }

  async function remove(c: Comment) {
    setComments((list) => list.filter((x) => x.id !== c.id));
    setReview((r) => r && { ...r, comments_count: Math.max(0, (r.comments_count ?? 1) - 1) });
    const { error: e } = await supabase.from('review_comments').delete().eq('id', c.id);
    if (e) {
      setError(friendlyError(e));
      load();
    }
  }

  if (missing) return <Screen><EmptyState title={t('reviews.notFound')} /></Screen>;
  if (!review) return <Screen><ActivityIndicator color={colors.accent} style={{ marginTop: space.xxl }} /></Screen>;

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen options={{ title: '' }} />
      <Screen scroll style={{ gap: space.md, paddingBottom: space.xxl * 3 }}>
        <ReportSheet target={reporting} onClose={() => setReporting(null)} />
        <ReviewCard review={{ ...review, body: review.body }} liked={liked} onToggleLike={me ? like : undefined} showAlbum full />
        {me && review.user_id !== me ? (
          <Pressable testID="report-review" onPress={() => setReporting({ type: 'review', id: review.id })} style={styles.reportLink} accessibilityRole="button">
            <Ionicons name="flag-outline" size={14} color={colors.textFaint} />
            <Text style={[type.small, { color: colors.textFaint }]}>{t('report.title.review')}</Text>
          </Pressable>
        ) : null}

        <Text style={type.label}>{t('reviews.comments', { count: comments.length })}</Text>
        {comments.length === 0 ? <Text style={type.small}>{t('reviews.noComments')}</Text> : null}
        {comments.map((c) => (
          <View key={c.id} style={styles.comment} testID={`comment-${c.id}`}>
            <Pressable onPress={() => c.author?.username && router.push({ pathname: '/u/[username]', params: { username: c.author.username } })} hitSlop={6}>
              <Avatar url={c.author?.avatar_url} name={c.author?.display_name || c.author?.username} size={32} />
            </Pressable>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.meta}>
                <Text style={styles.name}>{c.author?.display_name || `@${c.author?.username}`}</Text> · {timeAgo(c.created_at, i18n.language)}
              </Text>
              <MentionText style={styles.body} text={c.body} />
            </View>
            {me && (c.user_id === me || review.user_id === me) ? (
              <Pressable onPress={() => remove(c)} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('reviews.deleteComment')}>
                <Ionicons name="trash-outline" size={16} color={colors.textFaint} />
              </Pressable>
            ) : null}
            {me && c.user_id !== me ? (
              <Pressable testID={`report-comment-${c.id}`} onPress={() => setReporting({ type: 'comment', id: c.id })} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('report.title.comment')}>
                <Ionicons name="flag-outline" size={15} color={colors.textFaint} />
              </Pressable>
            ) : null}
          </View>
        ))}

        {error ? <Text style={[type.small, { color: colors.danger }]}>{error}</Text> : null}
        {me ? <MentionSuggestions text={draft} onPick={setDraft} /> : null}
        {me ? (
          <View style={styles.composer}>
            <TextInput
              testID="comment-input"
              value={draft}
              onChangeText={setDraft}
              placeholder={t('reviews.commentPlaceholder')}
              placeholderTextColor={colors.textFaint}
              selectionColor={colors.accent}
              multiline
              maxLength={2000}
              style={styles.input}
            />
            <Pressable
              testID="comment-send"
              onPress={send}
              disabled={!draft.trim() || sending}
              style={[styles.send, (!draft.trim() || sending) && { opacity: 0.4 }]}
              accessibilityRole="button"
              accessibilityLabel={t('reviews.send')}
            >
              {sending ? <ActivityIndicator color={colors.accentText} size="small" /> : <Ionicons name="arrow-up" size={20} color={colors.accentText} />}
            </Pressable>
          </View>
        ) : null}
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  reportLink: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', marginTop: -space.sm },
  comment: { flexDirection: 'row', gap: space.md, paddingVertical: space.sm },
  meta: { color: colors.textMuted, fontSize: 13 },
  name: { color: colors.text, fontWeight: '700' },
  body: { color: colors.text, fontSize: 15, lineHeight: 21 },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm, marginTop: space.sm },
  input: { flex: 1, minHeight: 44, maxHeight: 140, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, color: colors.text, paddingHorizontal: space.md, paddingVertical: 10, fontSize: 15 },
  send: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
});

import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useAuth } from '@/auth/AuthProvider';
import { Avatar } from '@/components/Avatar';
import { MentionSuggestions, MentionText } from '@/components/Mentions';
import { friendlyError } from '@/lib/errors';
import { timeAgo } from '@/lib/social';
import { supabase } from '@/lib/supabase';
import { colors, radius, space, type } from '@/theme';

type Comment = {
  id: string;
  body: string;
  created_at: string;
  user_id: string;
  author: { username: string | null; display_name: string | null; avatar_url: string | null } | null;
};
const COMMENT_SELECT = 'id, body, created_at, user_id, author:profiles!post_comments_user_id_fkey(username, display_name, avatar_url)';

/** Likes and comments under a Noticias post. Drafts (not published) show nothing. */
export function PostSocial({ postId, likesCount, published }: { postId: string; likesCount: number; published: boolean }) {
  const { t, i18n } = useTranslation();
  const { session, profile } = useAuth();
  const me = session?.user.id;
  const isTeam = profile?.role === 'staff' || profile?.role === 'curator';
  const [likes, setLikes] = useState(likesCount);
  const [liked, setLiked] = useState(false);
  const [comments, setComments] = useState<Comment[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [{ data: cs }, { data: like }] = await Promise.all([
      supabase.from('post_comments').select(COMMENT_SELECT).eq('post_id', postId).order('created_at').limit(300).returns<Comment[]>(),
      me ? supabase.from('post_likes').select('post_id').eq('post_id', postId).eq('user_id', me).maybeSingle() : Promise.resolve({ data: null }),
    ]);
    setComments(cs ?? []);
    setLiked(Boolean(like));
  }, [postId, me]);

  useEffect(() => {
    setLikes(likesCount);
  }, [likesCount]);
  useEffect(() => {
    load();
  }, [load]);

  if (!published) return null;

  async function toggleLike() {
    if (!me) return;
    const next = !liked;
    setLiked(next);
    setLikes((n) => n + (next ? 1 : -1));
    const { error: e } = next
      ? await supabase.from('post_likes').insert({ post_id: postId, user_id: me })
      : await supabase.from('post_likes').delete().eq('post_id', postId).eq('user_id', me);
    if (e) {
      setLiked(!next);
      setLikes((n) => n + (next ? -1 : 1));
    }
  }

  async function send() {
    const body = draft.trim();
    if (!me || !body) return;
    setSending(true);
    setError(null);
    const { data, error: e } = await supabase.from('post_comments').insert({ post_id: postId, user_id: me, body }).select(COMMENT_SELECT).single<Comment>();
    setSending(false);
    if (e) return setError(friendlyError(e));
    setComments((c) => [...c, data]);
    setDraft('');
  }

  async function remove(c: Comment) {
    setComments((list) => list.filter((x) => x.id !== c.id));
    const { error: e } = await supabase.from('post_comments').delete().eq('id', c.id);
    if (e) {
      setError(friendlyError(e));
      load();
    }
  }

  return (
    <View style={{ gap: space.md }}>
      <View style={styles.actions}>
        <Pressable
          testID="post-like"
          onPress={toggleLike}
          disabled={!me}
          style={({ pressed }) => [styles.likeButton, liked && styles.likeOn, pressed && { opacity: 0.7 }]}
          accessibilityRole="button"
          accessibilityState={{ selected: liked }}
          accessibilityLabel={t('news.like')}
        >
          <Ionicons name={liked ? 'heart' : 'heart-outline'} size={20} color={liked ? colors.accent : colors.text} />
          <Text style={styles.likeText}>{likes > 0 ? t('news.likes', { count: likes }) : t('news.like')}</Text>
        </Pressable>
        <View style={styles.countChip}>
          <Ionicons name="chatbubble-outline" size={18} color={colors.textMuted} />
          <Text style={type.small}>{comments.length}</Text>
        </View>
      </View>

      <Text style={type.label}>{t('reviews.comments', { count: comments.length })}</Text>
      {comments.length === 0 ? <Text style={type.small}>{t('news.noComments')}</Text> : null}
      {comments.map((c) => (
        <View key={c.id} style={styles.comment} testID={`post-comment-${c.id}`}>
          <Pressable onPress={() => c.author?.username && router.push({ pathname: '/u/[username]', params: { username: c.author.username } })} hitSlop={6}>
            <Avatar url={c.author?.avatar_url} name={c.author?.display_name || c.author?.username} size={32} />
          </Pressable>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={styles.meta}>
              <Text style={styles.name}>{c.author?.display_name || `@${c.author?.username}`}</Text> · {timeAgo(c.created_at, i18n.language)}
            </Text>
            <MentionText style={styles.body} text={c.body} />
          </View>
          {me && (c.user_id === me || isTeam) ? (
            <Pressable onPress={() => remove(c)} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('reviews.deleteComment')}>
              <Ionicons name="trash-outline" size={16} color={colors.textFaint} />
            </Pressable>
          ) : null}
        </View>
      ))}

      {error ? <Text style={[type.small, { color: colors.danger }]}>{error}</Text> : null}
      {me ? <MentionSuggestions text={draft} onPick={setDraft} /> : null}
      {me ? (
        <View style={styles.composer}>
          <TextInput
            testID="post-comment-input"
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
            testID="post-comment-send"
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
    </View>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', alignItems: 'center', gap: space.md, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: space.lg },
  likeButton: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: space.lg, minHeight: 40, borderRadius: radius.pill, backgroundColor: colors.surfaceAlt },
  likeOn: { backgroundColor: '#2A1712' },
  likeText: { color: colors.text, fontWeight: '700' },
  countChip: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  comment: { flexDirection: 'row', gap: space.md, paddingVertical: space.sm },
  meta: { color: colors.textMuted, fontSize: 13 },
  name: { color: colors.text, fontWeight: '700' },
  body: { color: colors.text, fontSize: 15, lineHeight: 21 },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm, marginTop: space.sm },
  input: { flex: 1, minHeight: 44, maxHeight: 140, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, color: colors.text, paddingHorizontal: space.md, paddingVertical: 10, fontSize: 15 },
  send: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
});

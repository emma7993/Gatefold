import { Ionicons } from '@expo/vector-icons';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useAuth } from '@/auth/AuthProvider';
import { Avatar } from '@/components/Avatar';
import { Cover } from '@/components/Cover';
import { describe, type Message, openShared } from '@/lib/inbox';
import { friendlyError } from '@/lib/errors';
import { timeAgo } from '@/lib/social';
import { supabase } from '@/lib/supabase';
import { colors, radius, space, type } from '@/theme';

type Person = { id: string; username: string; display_name: string | null; avatar_url: string | null };

/** One conversation: records / collections / reviews sent both ways, plus text. */
export default function Conversation() {
  const { t, i18n } = useTranslation();
  const { session } = useAuth();
  const me = session?.user.id;
  const { username } = useLocalSearchParams<{ username: string }>();
  const [other, setOther] = useState<Person | null | undefined>(undefined);
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scroller = useRef<{ scrollToEnd: (o?: { animated?: boolean }) => void }>(null);

  const load = useCallback(async () => {
    if (!me || !username) return;
    const { data: p } = await supabase.from('profiles').select('id, username, display_name, avatar_url').eq('username', username).maybeSingle<Person>();
    setOther(p ?? null);
    if (!p) return;
    const { data } = await supabase
      .from('shares')
      .select('id, sender_id, recipient_id, kind, subject_id, message, created_at, read_at')
      .or(`and(sender_id.eq.${me},recipient_id.eq.${p.id}),and(sender_id.eq.${p.id},recipient_id.eq.${me})`)
      .order('created_at', { ascending: true })
      .limit(300)
      .returns<Message[]>();
    setMessages(await describe(data ?? []));
    if ((data ?? []).some((m) => m.recipient_id === me && !m.read_at)) await supabase.rpc('mark_thread_read', { p_other: p.id });
  }, [me, username]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  async function send() {
    const text = draft.trim();
    if (!text || !other || !me || sending) return;
    setSending(true);
    setError(null);
    const { data, error: e } = await supabase
      .from('shares')
      .insert({ sender_id: me, recipient_id: other.id, kind: 'text', message: text })
      .select('id, sender_id, recipient_id, kind, subject_id, message, created_at, read_at')
      .single<Message>();
    setSending(false);
    if (e) {
      // RLS refuses people you don't follow and who never wrote to you.
      setError(e.code === '42501' ? t('inbox.notAllowed') : friendlyError(e));
      return;
    }
    setDraft('');
    setMessages((m) => [...(m ?? []), data]);
    setTimeout(() => scroller.current?.scrollToEnd({ animated: true }), 50);
  }

  const title = other ? other.display_name || `@${other.username}` : '';

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
      <Stack.Screen
        options={{
          headerTitle: () =>
            other ? (
              <Pressable onPress={() => router.push({ pathname: '/u/[username]', params: { username: other.username } })} style={styles.head}>
                <Avatar url={other.avatar_url} name={title} size={28} />
                <Text style={styles.headText} numberOfLines={1}>
                  {title}
                </Text>
              </Pressable>
            ) : null,
        }}
      />
      {other === null ? (
        <Text style={[type.body, { padding: space.lg }]}>{t('inbox.notFound')}</Text>
      ) : !messages ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: space.xxl }} />
      ) : (
        <ScrollView
          ref={scroller as never}
          contentContainerStyle={{ padding: space.lg, gap: space.sm, flexGrow: 1, justifyContent: 'flex-end' }}
          onContentSizeChange={() => scroller.current?.scrollToEnd({ animated: false })}
        >
          {messages.length === 0 ? <Text style={[type.small, { textAlign: 'center' }]}>{t('inbox.startHint')}</Text> : null}
          {messages.map((m) => {
            const mine = m.sender_id === me;
            return (
              <View key={m.id} style={{ alignItems: mine ? 'flex-end' : 'flex-start', gap: 4 }} testID={`msg-${m.kind}`}>
                {m.kind !== 'text' ? (
                  <Pressable onPress={() => openShared(m)} style={[styles.card, mine && styles.cardMine]} accessibilityRole="button">
                    {m.kind === 'shelf' ? (
                      <View style={styles.shelfIcon}>
                        <Ionicons name="albums-outline" size={22} color={colors.accent} />
                      </View>
                    ) : (
                      <Cover uri={m.cover} size={56} radius={radius.sm} />
                    )}
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={styles.cardKind}>{t(`inbox.kind_${m.kind}`)}</Text>
                      <Text style={styles.cardTitle} numberOfLines={1}>
                        {m.kind === 'shelf' ? `@${m.title ?? ''}` : (m.title ?? t('inbox.unavailable'))}
                      </Text>
                      {m.subtitle ? (
                        <Text style={type.small} numberOfLines={2}>
                          {m.subtitle}
                        </Text>
                      ) : null}
                    </View>
                  </Pressable>
                ) : null}
                {m.message ? (
                  <View style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleTheirs]}>
                    <Text style={[styles.bubbleText, mine && { color: colors.accentText }]}>{m.message}</Text>
                  </View>
                ) : null}
                <Text style={styles.time}>{timeAgo(m.created_at, i18n.language)}</Text>
              </View>
            );
          })}
        </ScrollView>
      )}
      {other ? (
        <View style={styles.composer}>
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <View style={styles.composerRow}>
            <TextInput
              testID="inbox-input"
              value={draft}
              onChangeText={setDraft}
              placeholder={t('inbox.placeholder')}
              placeholderTextColor={colors.textMuted}
              style={styles.input}
              maxLength={500}
              multiline
              onSubmitEditing={send}
              blurOnSubmit={false}
            />
            <Pressable
              testID="inbox-send"
              onPress={send}
              disabled={!draft.trim() || sending}
              style={[styles.send, (!draft.trim() || sending) && { opacity: 0.4 }]}
              accessibilityRole="button"
              accessibilityLabel={t('inbox.send')}
            >
              {sending ? <ActivityIndicator color={colors.accentText} size="small" /> : <Ionicons name="arrow-up" size={20} color={colors.accentText} />}
            </Pressable>
          </View>
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm, maxWidth: 240 },
  headText: { color: colors.text, fontSize: 16, fontWeight: '700' },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.sm,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    maxWidth: 300,
    width: '80%',
  },
  cardMine: { borderColor: colors.accent },
  cardKind: { color: colors.textMuted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
  cardTitle: { color: colors.text, fontSize: 15, fontWeight: '700' },
  shelfIcon: { width: 56, height: 56, borderRadius: radius.sm, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' },
  bubble: { paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: 18, maxWidth: '80%' },
  bubbleMine: { backgroundColor: colors.accent, borderBottomRightRadius: 4 },
  bubbleTheirs: { backgroundColor: colors.surface, borderBottomLeftRadius: 4 },
  bubbleText: { color: colors.text, fontSize: 15, lineHeight: 20 },
  time: { color: colors.textMuted, fontSize: 11 },
  composer: { padding: space.sm, paddingBottom: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, gap: 4 },
  composerRow: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm },
  input: {
    flex: 1,
    minHeight: 40,
    maxHeight: 120,
    borderRadius: 20,
    paddingHorizontal: space.md,
    paddingVertical: 10,
    backgroundColor: colors.surface,
    color: colors.text,
    fontSize: 15,
  },
  send: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  error: { color: colors.danger, fontSize: 13 },
});

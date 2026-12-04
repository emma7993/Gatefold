import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useAuth } from '@/auth/AuthProvider';
import { Avatar } from '@/components/Avatar';
import { Button } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import { colors, radius, space, type } from '@/theme';

export type ShareKind = 'album' | 'collection' | 'review';
type Person = { id: string; username: string | null; display_name: string | null; avatar_url: string | null };

/**
 * "Enviar a un amigo": pick people you follow, add a message, send. They get a
 * notification that opens the record, collection or review.
 */
export function SendToFriend({
  subject,
  onClose,
}: {
  subject: { kind: ShareKind; id: string; title: string; privateCollection?: boolean } | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { session } = useAuth();
  const me = session?.user.id;
  const [people, setPeople] = useState<Person[] | null>(null);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!subject || !me || people) return;
    supabase
      .from('follows')
      .select('person:profiles!follows_followee_id_fkey(id, username, display_name, avatar_url)')
      .eq('follower_id', me)
      .order('created_at', { ascending: false })
      .limit(500)
      .returns<{ person: Person | null }[]>()
      .then(({ data }) => setPeople((data ?? []).map((r) => r.person).filter((p): p is Person => Boolean(p?.username))));
  }, [subject, me, people]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return people ?? [];
    return (people ?? []).filter((p) => p.username?.includes(q) || p.display_name?.toLowerCase().includes(q));
  }, [people, query]);

  function close() {
    setPicked(new Set());
    setMessage('');
    setQuery('');
    setSent(0);
    setError(null);
    onClose();
  }

  function toggle(id: string) {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked(next);
  }

  async function send() {
    if (!subject || !me || !picked.size) return;
    setSending(true);
    setError(null);
    const rows = [...picked].map((recipient_id) => ({
      sender_id: me,
      recipient_id,
      kind: subject.kind,
      subject_id: subject.id,
      message: message.trim() || null,
    }));
    const { error: e } = await supabase.from('shares').insert(rows);
    setSending(false);
    if (e) return setError(e.code === '54000' ? t('send.tooMany') : friendlyError(e));
    setSent(rows.length);
  }

  return (
    <Modal visible={Boolean(subject)} transparent animationType="fade" onRequestClose={close}>
      <Pressable style={styles.backdrop} onPress={close} accessibilityLabel={t('common.cancel')} />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.bottom} pointerEvents="box-none">
        <View style={styles.sheet}>
          {sent ? (
            <View style={{ alignItems: 'center', gap: space.md, paddingVertical: space.lg }}>
              <Ionicons name="paper-plane" size={34} color={colors.accent} />
              <Text style={type.title}>{t('send.sent', { count: sent })}</Text>
              <Button label={t('common.done')} onPress={close} />
            </View>
          ) : (
            <>
              <Text style={type.title}>{t('send.title')}</Text>
              <Text style={type.small} numberOfLines={1}>{subject?.title}</Text>

              {subject?.privateCollection ? (
                <Text style={styles.warn}>{t('send.privateCollection')}</Text>
              ) : people === null ? (
                <ActivityIndicator color={colors.accent} />
              ) : people.length === 0 ? (
                <View style={{ gap: space.sm }}>
                  <Text style={type.body}>{t('send.noFriends')}</Text>
                  <Button variant="secondary" label={t('send.findPeople')} onPress={() => (close(), router.push('/search'))} />
                </View>
              ) : (
                <>
                  {people.length > 6 ? (
                    <TextInput
                      testID="send-search"
                      value={query}
                      onChangeText={setQuery}
                      placeholder={t('send.search')}
                      placeholderTextColor={colors.textFaint}
                      autoCapitalize="none"
                      style={styles.input}
                    />
                  ) : null}
                  <ScrollView style={{ maxHeight: 260 }} contentContainerStyle={{ gap: 2 }} keyboardShouldPersistTaps="handled">
                    {shown.map((p) => {
                      const on = picked.has(p.id);
                      return (
                        <Pressable key={p.id} testID={`send-to-${p.username}`} onPress={() => toggle(p.id)} style={[styles.person, on && styles.personOn]} accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
                          <Avatar url={p.avatar_url} name={p.display_name || p.username} size={36} />
                          <View style={{ flex: 1 }}>
                            <Text style={styles.name} numberOfLines={1}>{p.display_name || `@${p.username}`}</Text>
                            <Text style={type.small}>@{p.username}</Text>
                          </View>
                          <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={on ? colors.accent : colors.textFaint} />
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                  <TextInput
                    testID="send-message"
                    value={message}
                    onChangeText={setMessage}
                    placeholder={t('send.message')}
                    placeholderTextColor={colors.textFaint}
                    maxLength={500}
                    multiline
                    style={[styles.input, { minHeight: 56 }]}
                  />
                  {error ? <Text style={[type.small, { color: colors.danger }]}>{error}</Text> : null}
                  <Button
                    testID="send-go"
                    label={picked.size ? t('send.go', { count: picked.size }) : t('send.pick')}
                    onPress={send}
                    loading={sending}
                    disabled={!picked.size}
                    icon={<Ionicons name="paper-plane-outline" size={18} color={colors.accentText} />}
                  />
                </>
              )}
            </>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.55)' },
  bottom: { flex: 1, justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, padding: space.xl, gap: space.md, maxWidth: 640, width: '100%', alignSelf: 'center', maxHeight: '90%' },
  input: { minHeight: 44, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.bg, color: colors.text, paddingHorizontal: space.md, paddingVertical: 10, fontSize: 15 },
  person: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 6, paddingHorizontal: space.sm, borderRadius: radius.md },
  personOn: { backgroundColor: colors.surfaceAlt },
  name: { color: colors.text, fontWeight: '700', fontSize: 15 },
  warn: { color: colors.star, fontSize: 14, lineHeight: 20 },
});

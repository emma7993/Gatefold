import { Ionicons } from '@expo/vector-icons';
import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Avatar } from '@/components/Avatar';
import { EmptyState, Screen } from '@/components/ui';
import type { ShareKind } from '@/lib/inbox';
import { timeAgo } from '@/lib/social';
import { supabase } from '@/lib/supabase';
import { colors, space, type } from '@/theme';

type Thread = { other_id: string; last_id: string; last_kind: ShareKind; last_message: string | null; last_from_me: boolean; last_at: string; unread: number };
type Person = { id: string; username: string | null; display_name: string | null; avatar_url: string | null };

/** Mensajes: one row per person you've exchanged records or messages with. */
export default function Inbox() {
  const { t, i18n } = useTranslation();
  const [threads, setThreads] = useState<(Thread & { person: Person | null })[] | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase.rpc('inbox_threads');
    const list = ((data ?? []) as Thread[]).sort((a, b) => b.last_at.localeCompare(a.last_at));
    const ids = list.map((x) => x.other_id);
    const { data: people } = ids.length
      ? await supabase.from('profiles').select('id, username, display_name, avatar_url').in('id', ids).returns<Person[]>()
      : { data: [] as Person[] };
    const byId = new Map((people ?? []).map((p) => [p.id, p]));
    setThreads(list.map((x) => ({ ...x, person: byId.get(x.other_id) ?? null })).filter((x) => x.person?.username));
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  function preview(x: Thread) {
    const body = x.last_kind === 'text' ? (x.last_message ?? '') : t(`inbox.sent_${x.last_kind}`) + (x.last_message ? ` · ${x.last_message}` : '');
    return x.last_from_me ? t('inbox.you', { text: body }) : body;
  }

  return (
    <Screen scroll style={{ gap: space.sm, paddingBottom: space.xxl * 2 }}>
      <Stack.Screen options={{ title: t('inbox.title') }} />
      {!threads ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: space.xxl }} />
      ) : threads.length === 0 ? (
        <EmptyState title={t('inbox.emptyTitle')} body={t('inbox.emptyBody')} />
      ) : (
        threads.map((x) => (
          <Pressable
            key={x.other_id}
            testID={`thread-${x.person!.username}`}
            onPress={() => router.push({ pathname: '/inbox/[username]', params: { username: x.person!.username! } })}
            style={styles.row}
            accessibilityRole="button"
          >
            <Avatar url={x.person!.avatar_url} name={x.person!.display_name || x.person!.username || ''} size={48} />
            <View style={{ flex: 1, gap: 2 }}>
              <View style={styles.top}>
                <Text style={[styles.name, x.unread > 0 && { fontWeight: '800' }]} numberOfLines={1}>
                  {x.person!.display_name || `@${x.person!.username}`}
                </Text>
                <Text style={type.small}>{timeAgo(x.last_at, i18n.language)}</Text>
              </View>
              <View style={styles.top}>
                <Text style={[type.small, { flex: 1 }, x.unread > 0 && { color: colors.text, fontWeight: '600' }]} numberOfLines={1}>
                  {x.last_kind !== 'text' ? <Ionicons name="disc-outline" size={12} color={colors.textMuted} /> : null} {preview(x)}
                </Text>
                {x.unread > 0 ? (
                  <View style={styles.badge}>
                    <Text style={styles.badgeText}>{x.unread > 9 ? '9+' : x.unread}</Text>
                  </View>
                ) : null}
              </View>
            </View>
          </Pressable>
        ))
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm },
  top: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  name: { flex: 1, color: colors.text, fontSize: 16, fontWeight: '600' },
  badge: { minWidth: 20, height: 20, borderRadius: 10, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  badgeText: { color: colors.accentText, fontSize: 11, fontWeight: '800' },
});

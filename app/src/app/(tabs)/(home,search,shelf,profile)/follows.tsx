import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Avatar } from '@/components/Avatar';
import { EmptyState, Screen } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { colors, radius, space, type } from '@/theme';

type Person = { id: string; username: string | null; display_name: string | null; avatar_url: string | null };
type Tab = 'followers' | 'following';

// Followers / following of a profile.
export default function Follows() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ username: string; tab?: Tab }>();
  const [tab, setTab] = useState<Tab>(params.tab === 'following' ? 'following' : 'followers');
  const [people, setPeople] = useState<Person[] | null>(null);

  useEffect(() => {
    let alive = true;
    setPeople(null);
    (async () => {
      const { data: p } = await supabase.from('profiles').select('id').eq('username', params.username).maybeSingle();
      if (!p) return alive && setPeople([]);
      const q =
        tab === 'followers'
          ? supabase.from('follows').select('person:profiles!follows_follower_id_fkey(id, username, display_name, avatar_url)').eq('followee_id', p.id)
          : supabase.from('follows').select('person:profiles!follows_followee_id_fkey(id, username, display_name, avatar_url)').eq('follower_id', p.id);
      const { data } = await q.order('created_at', { ascending: false }).limit(500).returns<{ person: Person | null }[]>();
      if (alive) setPeople((data ?? []).map((r) => r.person).filter((x): x is Person => Boolean(x?.username)));
    })();
    return () => {
      alive = false;
    };
  }, [params.username, tab]);

  return (
    <Screen scroll style={{ gap: space.lg, paddingBottom: space.xxl * 2 }}>
      <Stack.Screen options={{ title: `@${params.username}` }} />
      <View style={styles.tabs}>
        {(['followers', 'following'] as Tab[]).map((k) => (
          <Pressable key={k} onPress={() => setTab(k)} style={[styles.tab, tab === k && styles.tabOn]} accessibilityRole="tab" accessibilityState={{ selected: tab === k }}>
            <Text style={[styles.tabText, tab === k && { color: colors.accentText }]}>{t(`profile.${k}`)}</Text>
          </Pressable>
        ))}
      </View>
      {!people ? <ActivityIndicator color={colors.accent} /> : null}
      {people && people.length === 0 ? <EmptyState title={t(tab === 'followers' ? 'follows.noFollowers' : 'follows.noFollowing')} /> : null}
      {people?.map((p) => (
        <Pressable key={p.id} style={styles.row} onPress={() => router.push({ pathname: '/u/[username]', params: { username: p.username! } })} accessibilityRole="button">
          <Avatar url={p.avatar_url} name={p.display_name || p.username} size={44} />
          <View style={{ flex: 1 }}>
            <Text style={styles.name} numberOfLines={1}>{p.display_name || `@${p.username}`}</Text>
            <Text style={type.small}>@{p.username}</Text>
          </View>
        </Pressable>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  tabs: { flexDirection: 'row', gap: space.sm },
  tab: { minHeight: 36, paddingHorizontal: space.lg, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, justifyContent: 'center' },
  tabOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  tabText: { color: colors.text, fontWeight: '600', fontSize: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 6 },
  name: { color: colors.text, fontWeight: '700', fontSize: 15 },
});

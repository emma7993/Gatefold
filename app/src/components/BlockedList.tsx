import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Avatar } from '@/components/Avatar';
import { supabase } from '@/lib/supabase';
import { colors, radius, space, type } from '@/theme';

type Blocked = { id: string; username: string | null; display_name: string | null; avatar_url: string | null };

/** Settings → "Cuentas bloqueadas": unblock people (they are hidden everywhere else). */
export function BlockedList() {
  const { t } = useTranslation();
  const [list, setList] = useState<Blocked[] | null>(null);

  useEffect(() => {
    supabase.rpc('my_blocked_profiles').then(({ data }) => setList((data ?? []) as Blocked[]));
  }, []);

  async function unblock(b: Blocked) {
    setList((l) => (l ?? []).filter((x) => x.id !== b.id));
    const { data: auth } = await supabase.auth.getUser();
    await supabase.from('blocks').delete().eq('blocker_id', auth.user?.id ?? '').eq('blocked_id', b.id);
  }

  if (!list) return null;
  return (
    <View style={{ gap: space.sm }}>
      <Text style={type.label}>{t('block.listTitle')}</Text>
      {list.length === 0 ? <Text style={type.small}>{t('block.none')}</Text> : null}
      {list.map((b) => (
        <View key={b.id} style={styles.row}>
          <Avatar url={b.avatar_url} name={b.display_name || b.username} size={36} />
          <Text style={styles.name} numberOfLines={1}>@{b.username}</Text>
          <Pressable testID={`unblock-${b.username}`} onPress={() => unblock(b)} style={styles.btn} accessibilityRole="button">
            <Text style={styles.btnText}>{t('block.unblock')}</Text>
          </Pressable>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  name: { flex: 1, color: colors.text, fontWeight: '600', fontSize: 15 },
  btn: { minHeight: 34, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, justifyContent: 'center' },
  btnText: { color: colors.text, fontWeight: '600', fontSize: 13 },
});

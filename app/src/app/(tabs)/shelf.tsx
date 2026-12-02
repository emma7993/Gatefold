import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useAuth } from '@/auth/AuthProvider';
import { Cover } from '@/components/Cover';
import { Button, Screen } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { colors, radius, space, type } from '@/theme';

type Row = { id: string; format: string; album: { id: string; title: string; artist_credit: string; cover_thumb_url: string | null; cover_url: string | null } | null };
const FILTERS = ['all', 'vinyl', 'cd', 'cassette'] as const;

// Estante: my physical records. Scanning a barcode is the fastest way in.
export default function Shelf() {
  const { t } = useTranslation();
  const { session } = useAuth();
  const me = session?.user.id;
  const [rows, setRows] = useState<Row[]>([]);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('all');

  const load = useCallback(async () => {
    if (!me) return;
    const { data } = await supabase
      .from('shelf_items')
      .select('id, format, album:albums(id, title, artist_credit, cover_thumb_url, cover_url)')
      .eq('user_id', me)
      .eq('status', 'owned')
      .order('created_at', { ascending: false })
      .returns<Row[]>();
    setRows(data ?? []);
  }, [me]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const shown = filter === 'all' ? rows : rows.filter((r) => r.format === filter);

  return (
    <Screen style={{ paddingBottom: 0, gap: space.md }}>
      <Text style={type.title}>{t('tabs.shelf')}</Text>
      <Button testID="shelf-scan" label={t('add.scan')} onPress={() => router.push('/scan')} icon={<Ionicons name="barcode-outline" size={20} color={colors.accentText} />} />
      <View style={styles.filters}>
        {FILTERS.map((f) => (
          <Pressable key={f} onPress={() => setFilter(f)} style={[styles.filter, filter === f && styles.filterOn]} accessibilityRole="tab" accessibilityState={{ selected: filter === f }}>
            <Text style={[styles.filterText, filter === f && { color: colors.text }]}>
              {f === 'all' ? `${rows.length}` : `${t(`shelf2.formats.${f}`)} ${rows.filter((r) => r.format === f).length}`}
            </Text>
          </Pressable>
        ))}
      </View>
      <ScrollView contentContainerStyle={{ paddingBottom: space.xxl }}>
        {shown.length === 0 ? <Text style={[type.small, { paddingVertical: space.lg }]}>{t('shelf2.emptyMine')}</Text> : null}
        <View style={styles.grid}>
          {shown.map((it) =>
            it.album ? (
              <Pressable
                key={it.id}
                style={styles.tile}
                onPress={() => router.push({ pathname: '/album/[id]', params: { id: it.album!.id } })}
                accessibilityRole="button"
                accessibilityLabel={`${it.album.title}, ${t(`shelf2.formats.${it.format}`)}`}
              >
                <View style={{ width: '100%', aspectRatio: 1 }}>
                  <Cover uri={it.album.cover_thumb_url ?? it.album.cover_url} size={200} style={{ width: '100%', height: '100%' }} />
                  <Text style={styles.badge}>{t(`shelf2.formats.${it.format}`)}</Text>
                </View>
                <Text style={styles.title} numberOfLines={1}>
                  {it.album.title}
                </Text>
                <Text style={type.small} numberOfLines={1}>
                  {it.album.artist_credit}
                </Text>
              </Pressable>
            ) : null,
          )}
        </View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  filters: { flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' },
  filter: { minHeight: 36, paddingHorizontal: space.md, borderRadius: radius.pill, backgroundColor: colors.surface, justifyContent: 'center' },
  filterOn: { backgroundColor: colors.surfaceAlt, borderWidth: 1, borderColor: colors.border },
  filterText: { color: colors.textMuted, fontWeight: '600', fontSize: 13 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  tile: { width: '30%', flexGrow: 1, maxWidth: '32%', gap: 2 },
  title: { color: colors.text, fontSize: 13, fontWeight: '600', marginTop: 4 },
  badge: {
    position: 'absolute',
    right: 4,
    bottom: 4,
    backgroundColor: colors.bg,
    color: colors.text,
    fontSize: 10,
    fontWeight: '700',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    overflow: 'hidden',
  },
});

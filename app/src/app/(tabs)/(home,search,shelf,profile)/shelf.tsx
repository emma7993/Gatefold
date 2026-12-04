import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useAuth } from '@/auth/AuthProvider';
import { CollectionCard, type CollectionRow } from '@/components/CollectionCard';
import { Cover } from '@/components/Cover';
import { Button, Screen, ToggleRow } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import { colors, radius, space, type } from '@/theme';

type Row = { id: string; format: string; album: { id: string; title: string; artist_credit: string; cover_thumb_url: string | null; cover_url: string | null } | null };
type Mode = 'collections' | 'physical';
const FILTERS = ['all', 'vinyl', 'cd', 'cassette'] as const;

// Estante: my collections and my physical records.
export default function Shelf() {
  const { t } = useTranslation();
  const { session } = useAuth();
  const me = session?.user.id;
  const [mode, setMode] = useState<Mode>('collections');
  const [collections, setCollections] = useState<CollectionRow[] | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('all');
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPublic, setNewPublic] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!me) return;
    const [{ data: cols }, { data: shelf }] = await Promise.all([
      supabase
        .from('collections')
        .select('id, title, kind, visibility, items_count, collection_albums(album:albums(cover_thumb_url, cover_url))')
        .eq('owner_id', me)
        .order('kind', { ascending: false })
        .order('updated_at', { ascending: false })
        .order('position', { referencedTable: 'collection_albums' })
        .limit(4, { referencedTable: 'collection_albums' })
        .returns<CollectionRow[]>(),
      supabase
        .from('shelf_items')
        .select('id, format, album:albums(id, title, artist_credit, cover_thumb_url, cover_url)')
        .eq('user_id', me)
        .eq('status', 'owned')
        .order('created_at', { ascending: false })
        .returns<Row[]>(),
    ]);
    setCollections(cols ?? []);
    setRows(shelf ?? []);
  }, [me]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  async function create() {
    if (!newName.trim()) return;
    setBusy(true);
    setError(null);
    const { data, error: rpcError } = await supabase.rpc('create_collection', { p_title: newName.trim(), p_visibility: newPublic ? 'public' : 'private' });
    setBusy(false);
    if (rpcError || !data) {
      setError(friendlyError(rpcError));
      return;
    }
    setCreating(false);
    setNewName('');
    router.push({ pathname: '/collection/[id]', params: { id: data as string } });
  }

  const shown = filter === 'all' ? rows : rows.filter((r) => r.format === filter);

  return (
    <Screen style={{ paddingBottom: 0, gap: space.md }}>
      <Text style={type.title}>{t('tabs.shelf')}</Text>
      <View style={styles.segment} accessibilityRole="tablist">
        {(['collections', 'physical'] as const).map((m) => (
          <Pressable
            key={m}
            testID={`shelf-${m}`}
            onPress={() => setMode(m)}
            accessibilityRole="tab"
            accessibilityState={{ selected: mode === m }}
            style={[styles.segmentItem, mode === m && styles.segmentOn]}
          >
            <Text style={[styles.segmentText, mode === m && { color: colors.text }]}>{t(`shelf2.${m}`)}</Text>
          </Pressable>
        ))}
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: space.xxl * 2, gap: space.md }} keyboardShouldPersistTaps="handled">
        {mode === 'collections' ? (
          <>
            {creating ? (
              <View style={{ gap: space.sm }}>
              <View style={styles.newRow}>
                <TextInput
                  testID="shelf-new-collection"
                  value={newName}
                  onChangeText={setNewName}
                  placeholder={t('add.newCollectionPlaceholder')}
                  placeholderTextColor={colors.textFaint}
                  style={[styles.newInput, { outlineStyle: 'none' } as object]}
                  autoFocus
                  maxLength={100}
                  onSubmitEditing={create}
                  returnKeyType="done"
                />
                <Button label={t('shelf2.create')} onPress={create} loading={busy} disabled={!newName.trim()} />
              </View>
              <ToggleRow label={t('collection.publicToggle')} hint={newPublic ? t('collection.publicHint') : t('collection.privateHint')} value={newPublic} onValueChange={setNewPublic} />
              </View>
            ) : (
              <Button
                testID="shelf-create"
                variant="secondary"
                label={t('add.newCollection')}
                onPress={() => setCreating(true)}
                icon={<Ionicons name="add" size={20} color={colors.text} />}
              />
            )}
            {error ? <Text style={[type.small, { color: colors.danger }]}>{error}</Text> : null}
            {collections === null ? (
              <ActivityIndicator color={colors.accent} />
            ) : collections.length ? (
              collections.map((c) => <CollectionCard key={c.id} c={c} />)
            ) : (
              <Text style={[type.small, { paddingVertical: space.lg }]}>{t('collection.noneMine')}</Text>
            )}
          </>
        ) : (
          <>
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
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  segment: { flexDirection: 'row', backgroundColor: colors.surface, borderRadius: radius.pill, padding: 4, alignSelf: 'flex-start' },
  segmentItem: { paddingHorizontal: space.lg, paddingVertical: space.sm, borderRadius: radius.pill, minHeight: 36, justifyContent: 'center' },
  segmentOn: { backgroundColor: colors.surfaceAlt },
  segmentText: { color: colors.textMuted, fontWeight: '600', fontSize: 14 },
  newRow: { gap: space.sm },
  newInput: {
    minHeight: 52,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.accent,
    paddingHorizontal: space.lg,
    color: colors.text,
    fontSize: 16,
  },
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

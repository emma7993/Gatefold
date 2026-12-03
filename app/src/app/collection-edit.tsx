import { Ionicons } from '@expo/vector-icons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Cover } from '@/components/Cover';
import { Button, Choice, Field, Screen, ToggleRow } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import { colors, radius, space, type } from '@/theme';

type Visibility = 'public' | 'unlisted' | 'private';
type Row = { id: string; album: { title: string; artist_credit: string; cover_thumb_url: string | null; cover_url: string | null } | null };
type Detail = { id: string; title: string; description: string | null; kind: 'custom' | 'listen_later'; visibility: Visibility; is_ranked: boolean };

const VISIBILITIES: Visibility[] = ['public', 'unlisted', 'private'];

function confirm(message: string, onYes: () => void, yes: string, no: string) {
  if (Platform.OS === 'web') {
    if (window.confirm(message)) onYes();
  } else {
    Alert.alert(message, undefined, [{ text: no, style: 'cancel' }, { text: yes, style: 'destructive', onPress: onYes }]);
  }
}

// Edit a collection: name, description, visibility, ranked, order and albums; or delete it.
export default function CollectionEdit() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [c, setC] = useState<Detail | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<Visibility>('public');
  const [ranked, setRanked] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [original, setOriginal] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const [{ data }, { data: items }] = await Promise.all([
        supabase.from('collections').select('id, title, description, kind, visibility, is_ranked').eq('id', id).maybeSingle<Detail>(),
        supabase
          .from('collection_albums')
          .select('id, album:albums(title, artist_credit, cover_thumb_url, cover_url)')
          .eq('collection_id', id)
          .order('position')
          .order('id')
          .returns<Row[]>(),
      ]);
      if (!data) return router.back();
      setC(data);
      setTitle(data.title);
      setDescription(data.description ?? '');
      setVisibility(data.visibility);
      setRanked(data.is_ranked);
      setRows(items ?? []);
      setOriginal((items ?? []).map((r) => r.id));
    })();
  }, [id]);

  function move(i: number, d: -1 | 1) {
    const j = i + d;
    if (j < 0 || j >= rows.length) return;
    const next = [...rows];
    [next[i], next[j]] = [next[j], next[i]];
    setRows(next);
  }

  async function save() {
    if (!c) return;
    const name = title.trim();
    if (c.kind === 'custom' && !name) return setError(t('collectionEdit.nameRequired'));
    setSaving(true);
    setError(null);
    const ids = rows.map((r) => r.id);
    const removed = original.filter((x) => !ids.includes(x));
    const reordered = ids.some((x, i) => x !== original.filter((o) => ids.includes(o))[i]);
    const results = await Promise.all([
      supabase
        .from('collections')
        .update({ ...(c.kind === 'custom' ? { title: name } : {}), description: description.trim() || null, visibility, is_ranked: ranked })
        .eq('id', c.id),
      removed.length ? supabase.from('collection_albums').delete().in('id', removed) : null,
      // Small sequential positions sort before new appends (timestamps), so new records still land at the end.
      ...(reordered ? ids.map((rid, i) => supabase.from('collection_albums').update({ position: String(i + 1).padStart(20, '0') }).eq('id', rid)) : []),
    ]);
    setSaving(false);
    const failed = results.find((r) => r && r.error);
    if (failed?.error) return setError(friendlyError(failed.error));
    router.back();
  }

  function remove() {
    if (!c) return;
    confirm(
      t('collectionEdit.deleteConfirm', { title: c.title }),
      async () => {
        const { error: e } = await supabase.from('collections').delete().eq('id', c.id);
        if (e) return setError(friendlyError(e));
        if (router.canDismiss()) router.dismissAll();
        router.replace('/shelf');
      },
      t('collectionEdit.delete'),
      t('common.cancel'),
    );
  }

  if (!c) return <Screen><ActivityIndicator color={colors.accent} style={{ marginTop: space.xxl }} /></Screen>;

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen options={{ title: t('collectionEdit.title') }} />
      <Screen scroll style={{ gap: space.lg, paddingBottom: space.xxl * 2 }}>
        {c.kind === 'custom' ? (
          <Field testID="ce-title" label={t('collectionEdit.name')} value={title} onChangeText={setTitle} maxLength={100} />
        ) : (
          <Text style={type.title}>{t('add.listenLater')}</Text>
        )}
        <Field
          testID="ce-description"
          label={t('collectionEdit.description')}
          value={description}
          onChangeText={setDescription}
          placeholder={t('collectionEdit.descriptionPlaceholder')}
          multiline
          maxLength={2000}
          style={{ minHeight: 90 }}
        />

        <View style={{ gap: space.sm }}>
          <Text style={type.label}>{t('collectionEdit.visibility')}</Text>
          {VISIBILITIES.map((v) => (
            <Choice key={v} label={t(`collection.visibility.${v}`)} hint={t(`collectionEdit.visibilityHint.${v}`)} selected={visibility === v} onPress={() => setVisibility(v)} />
          ))}
        </View>

        <ToggleRow label={t('collectionEdit.ranked')} hint={t('collectionEdit.rankedHint')} value={ranked} onValueChange={setRanked} />

        <View style={{ gap: space.sm }}>
          <Text style={type.label}>{t('collectionEdit.albums', { count: rows.length })}</Text>
          {rows.length === 0 ? <Text style={type.small}>{t('collection.empty')}</Text> : null}
          {rows.map((r, i) => (
            <View key={r.id} style={styles.row} testID={`ce-row-${i}`}>
              {ranked ? <Text style={styles.rank}>{i + 1}</Text> : null}
              <Cover uri={r.album?.cover_thumb_url ?? r.album?.cover_url ?? null} size={44} />
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle} numberOfLines={1}>{r.album?.title}</Text>
                <Text style={type.small} numberOfLines={1}>{r.album?.artist_credit}</Text>
              </View>
              <Pressable onPress={() => move(i, -1)} disabled={i === 0} style={styles.icon} accessibilityLabel={t('collectionEdit.up')} hitSlop={4}>
                <Ionicons name="chevron-up" size={20} color={i === 0 ? colors.textFaint : colors.text} />
              </Pressable>
              <Pressable onPress={() => move(i, 1)} disabled={i === rows.length - 1} style={styles.icon} accessibilityLabel={t('collectionEdit.down')} hitSlop={4}>
                <Ionicons name="chevron-down" size={20} color={i === rows.length - 1 ? colors.textFaint : colors.text} />
              </Pressable>
              <Pressable testID={`ce-remove-${i}`} onPress={() => setRows(rows.filter((x) => x.id !== r.id))} style={styles.icon} accessibilityLabel={t('collectionEdit.remove')} hitSlop={4}>
                <Ionicons name="close-circle-outline" size={20} color={colors.danger} />
              </Pressable>
            </View>
          ))}
        </View>

        {error ? <Text style={[type.small, { color: colors.danger }]}>{error}</Text> : null}
        <Button testID="ce-save" label={t('collectionEdit.save')} onPress={save} loading={saving} />
        {c.kind === 'custom' ? <Button testID="ce-delete" variant="danger" label={t('collectionEdit.deleteCollection')} onPress={remove} /> : null}
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: 6, paddingHorizontal: space.sm, borderRadius: radius.md, backgroundColor: colors.surface },
  rowTitle: { color: colors.text, fontWeight: '600', fontSize: 14 },
  rank: { color: colors.textMuted, fontWeight: '800', width: 20, textAlign: 'center' },
  icon: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
});

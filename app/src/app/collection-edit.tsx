import { Ionicons } from '@expo/vector-icons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';

import { Cover } from '@/components/Cover';
import { ReorderList } from '@/components/ReorderList';
import { Button, Choice, Field, Screen, ToggleRow } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import { colors, radius, space, type } from '@/theme';

type Visibility = 'public' | 'unlisted' | 'private';
type Row = { id: string; note: string | null; album: { title: string; artist_credit: string; cover_thumb_url: string | null; cover_url: string | null } | null };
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
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [openNote, setOpenNote] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const [{ data }, { data: items }] = await Promise.all([
        supabase.from('collections').select('id, title, description, kind, visibility, is_ranked').eq('id', id).maybeSingle<Detail>(),
        supabase
          .from('collection_albums')
          .select('id, note, album:albums(title, artist_credit, cover_thumb_url, cover_url)')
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
      setNotes(Object.fromEntries((items ?? []).map((r) => [r.id, r.note ?? ''])));
    })();
  }, [id]);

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
      ...rows
        .filter((r) => (notes[r.id] ?? '').trim() !== (r.note ?? ''))
        .map((r) => supabase.from('collection_albums').update({ note: notes[r.id].trim() || null }).eq('id', r.id)),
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
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['left', 'right']}>
      <ScrollView scrollEnabled={!dragging} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: space.lg, padding: space.xl, paddingBottom: space.xxl * 2 }}>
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
          <ReorderList
            items={rows}
            keyOf={(r) => r.id}
            onReorder={setRows}
            onDragChange={setDragging}
            handleLabel={t('collectionEdit.drag')}
            upLabel={t('collectionEdit.up')}
            downLabel={t('collectionEdit.down')}
            renderItem={(r, i, handle, position) => (
              <View style={styles.rowWrap} testID={`ce-row-${i}`}>
                <View style={styles.row}>
                  {handle}
                  {ranked ? <Text style={styles.rank}>{position + 1}</Text> : null}
                  <Cover uri={r.album?.cover_thumb_url ?? r.album?.cover_url ?? null} size={44} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowTitle} numberOfLines={1}>{r.album?.title}</Text>
                    <Text style={type.small} numberOfLines={1}>{r.album?.artist_credit}</Text>
                  </View>
                  <Pressable testID={`ce-note-${i}`} onPress={() => setOpenNote(openNote === r.id ? null : r.id)} style={styles.icon} accessibilityLabel={t('collectionEdit.note')} hitSlop={4}>
                    <Ionicons name={notes[r.id] ? 'chatbox-ellipses' : 'chatbox-outline'} size={19} color={notes[r.id] ? colors.accent : colors.textMuted} />
                  </Pressable>
                  <Pressable testID={`ce-remove-${i}`} onPress={() => setRows(rows.filter((x) => x.id !== r.id))} style={styles.icon} accessibilityLabel={t('collectionEdit.remove')} hitSlop={4}>
                    <Ionicons name="close-circle-outline" size={20} color={colors.danger} />
                  </Pressable>
                </View>
                {openNote === r.id ? (
                  <TextInput
                    testID={`ce-note-input-${i}`}
                    value={notes[r.id] ?? ''}
                    onChangeText={(v) => setNotes({ ...notes, [r.id]: v })}
                    placeholder={t('collectionEdit.notePlaceholder')}
                    placeholderTextColor={colors.textFaint}
                    selectionColor={colors.accent}
                    multiline
                    maxLength={1000}
                    autoFocus
                    style={styles.noteInput}
                  />
                ) : notes[r.id] ? (
                  <Text style={styles.notePreview} numberOfLines={2}>{notes[r.id]}</Text>
                ) : null}
              </View>
            )}
          />
        </View>

        {error ? <Text style={[type.small, { color: colors.danger }]}>{error}</Text> : null}
        <Button testID="ce-save" label={t('collectionEdit.save')} onPress={save} loading={saving} />
        {c.kind === 'custom' ? <Button testID="ce-delete" variant="danger" label={t('collectionEdit.deleteCollection')} onPress={remove} /> : null}
      </ScrollView>
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  rowWrap: { borderRadius: radius.md, backgroundColor: colors.surface, paddingVertical: 6, paddingRight: space.sm, gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  noteInput: { marginLeft: 40, marginBottom: 4, minHeight: 60, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.bg, color: colors.text, padding: space.sm, fontSize: 14, textAlignVertical: 'top' },
  notePreview: { marginLeft: 40, marginBottom: 4, color: colors.textMuted, fontSize: 13, fontStyle: 'italic' },
  rowTitle: { color: colors.text, fontWeight: '600', fontSize: 14 },
  rank: { color: colors.textMuted, fontWeight: '800', width: 20, textAlign: 'center' },
  icon: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
});

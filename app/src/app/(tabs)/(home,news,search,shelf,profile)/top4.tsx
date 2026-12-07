import { Ionicons } from '@expo/vector-icons';
import { router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useAuth } from '@/auth/AuthProvider';
import { AlbumPicker } from '@/components/AlbumPicker';
import { Cover } from '@/components/Cover';
import { Button, Screen } from '@/components/ui';
import { albumKey, ensureAlbumId } from '@/lib/albums';
import { friendlyError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import type { Album, SearchResult } from '@/lib/types';
import { colors, radius, space, type } from '@/theme';

type Slot = Pick<Album, 'id' | 'title' | 'artist_credit' | 'cover_thumb_url' | 'cover_url'> | null;

export default function Top4Editor() {
  const { t } = useTranslation();
  const { session } = useAuth();
  const me = session?.user.id;
  const [slots, setSlots] = useState<Slot[]>([null, null, null, null]);
  const [selected, setSelected] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!me) return;
    supabase
      .from('profile_favorites')
      .select('position, album:albums(id, title, artist_credit, cover_thumb_url, cover_url)')
      .eq('user_id', me)
      .returns<{ position: number; album: Slot }[]>()
      .then(({ data }) => {
        const next: Slot[] = [null, null, null, null];
        for (const f of data ?? []) next[f.position - 1] = f.album;
        setSlots(next);
        const firstEmpty = next.findIndex((s) => !s);
        setSelected(firstEmpty === -1 ? 0 : firstEmpty);
      });
  }, [me]);

  async function pick(r: SearchResult) {
    setBusy(albumKey(r));
    setError(null);
    const id = await ensureAlbumId(r);
    setBusy(null);
    if (!id) {
      setError(t('search.importError'));
      return;
    }
    setSlots((prev) => {
      const next = prev.map((s) => (s?.id === id ? null : s)); // no duplicates
      next[selected] = { id, title: r.title, artist_credit: r.artist_credit, cover_thumb_url: r.cover_thumb_url, cover_url: r.cover_thumb_url };
      const nextEmpty = next.findIndex((s, i) => !s && i !== selected);
      if (nextEmpty !== -1) setSelected(nextEmpty);
      return next;
    });
  }

  async function save() {
    setSaving(true);
    setError(null);
    const ids = slots.filter((s): s is NonNullable<Slot> => Boolean(s)).map((s) => s.id);
    const { error: rpcError } = await supabase.rpc('set_favorites', { album_ids: ids });
    setSaving(false);
    if (rpcError) {
      setError(friendlyError(rpcError));
      return;
    }
    router.back();
  }

  return (
    <Screen scroll style={{ gap: space.lg, paddingBottom: space.xxl * 2 }}>
      <Stack.Screen options={{ title: t('top4.title') }} />
      <Text style={type.small}>{t('top4.hint')}</Text>

      <View style={styles.slots}>
        {slots.map((s, i) => (
          <View key={i} style={{ flex: 1, gap: 6 }}>
            <Pressable
              testID={`slot-${i + 1}`}
              onPress={() => setSelected(i)}
              accessibilityRole="button"
              accessibilityState={{ selected: selected === i }}
              accessibilityLabel={`${t('top4.slot', { n: i + 1 })}: ${s ? s.title : t('top4.empty')}`}
              style={[styles.slot, selected === i && styles.slotSelected]}
            >
              {s ? (
                <Cover uri={s.cover_thumb_url ?? s.cover_url} size={200} style={{ width: '100%', height: '100%', borderWidth: 0 }} />
              ) : (
                <Text style={styles.slotNumber}>{i + 1}</Text>
              )}
            </Pressable>
            {s ? (
              <Pressable
                onPress={() => setSlots((prev) => prev.map((x, j) => (j === i ? null : x)))}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={`${t('top4.remove')} ${s.title}`}
                style={styles.remove}
              >
                <Ionicons name="close" size={14} color={colors.textMuted} />
                <Text style={type.small}>{t('top4.remove')}</Text>
              </Pressable>
            ) : null}
          </View>
        ))}
      </View>

      <Button testID="save-top4" label={t('top4.save')} onPress={save} loading={saving} />
      {error ? <Text style={[type.small, { color: colors.danger }]}>{error}</Text> : null}

      <Text style={type.label}>{t('top4.slot', { n: selected + 1 })}</Text>
      <AlbumPicker placeholder={t('top4.searchPlaceholder')} onPick={pick} busyMbid={busy} clearOnPick />
    </Screen>
  );
}

const styles = StyleSheet.create({
  slots: { flexDirection: 'row', gap: space.sm },
  slot: {
    aspectRatio: 1,
    width: '100%',
    borderRadius: radius.sm,
    backgroundColor: colors.sleeve,
    borderWidth: 2,
    borderColor: colors.innerLine,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  slotSelected: { borderColor: colors.accent },
  slotNumber: { color: colors.textFaint, fontSize: 24, fontWeight: '800' },
  remove: { flexDirection: 'row', alignItems: 'center', gap: 2, alignSelf: 'center', minHeight: 28 },
});

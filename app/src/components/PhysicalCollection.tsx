import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useAuth } from '@/auth/AuthProvider';
import { SendToFriend } from '@/components/SendToFriend';
import { ShelfView } from '@/components/ShelfView';
import { ToggleRow } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import { colors, radius, space, type } from '@/theme';

type Row = { id: string; format: string; album: { id: string; title: string; artist_credit: string; cover_thumb_url: string | null; cover_url: string | null } | null };
const FILTERS = ['all', 'vinyl', 'cd', 'cassette'] as const;

/**
 * Someone's physical collection (vinyl, CD, cassette) on a shelf. The owner
 * gets the "public" switch; anyone signed in can send it to a friend.
 */
export function PhysicalCollection({ ownerId, username, shelfPublic }: { ownerId: string; username: string; shelfPublic: boolean }) {
  const { t } = useTranslation();
  const { session, refreshProfile } = useAuth();
  const me = session?.user.id;
  const mine = me === ownerId;
  const [rows, setRows] = useState<Row[] | null>(null);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('all');
  const [isPublic, setIsPublic] = useState(shelfPublic);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('shelf_items')
      .select('id, format, album:albums(id, title, artist_credit, cover_thumb_url, cover_url)')
      .eq('user_id', ownerId)
      .eq('status', 'owned')
      .order('created_at', { ascending: false })
      .returns<Row[]>();
    setRows(data ?? []);
  }, [ownerId]);

  useFocusEffect(
    useCallback(() => {
      load();
      setIsPublic(shelfPublic);
    }, [load, shelfPublic]),
  );

  async function setPublic(on: boolean) {
    setIsPublic(on);
    setError(null);
    const { error: e } = await supabase.from('profiles').update({ shelf_public: on }).eq('id', ownerId);
    if (e) {
      setIsPublic(!on);
      setError(friendlyError(e));
    } else refreshProfile();
  }

  if (!mine && !shelfPublic) return <Text style={[type.small, { paddingVertical: space.lg }]}>{t('physical.hidden')}</Text>;
  if (!rows) return <ActivityIndicator color={colors.accent} style={{ marginTop: space.lg }} />;
  const shown = filter === 'all' ? rows : rows.filter((r) => r.format === filter);

  return (
    <View style={{ gap: space.md }}>
      <SendToFriend
        subject={sending ? { kind: 'shelf', id: ownerId, title: mine ? t('physical.mine') : t('physical.of', { username }), blockedReason: mine && !isPublic ? t('send.privateShelf') : undefined } : null}
        onClose={() => setSending(false)}
      />
      {mine ? (
        <View testID="shelf-public-toggle">
          <ToggleRow label={t('physical.publicToggle')} hint={isPublic ? t('physical.publicHint') : t('collection.privateHint')} value={isPublic} onValueChange={setPublic} />
          {error ? <Text style={[type.small, { color: colors.danger }]}>{error}</Text> : null}
        </View>
      ) : null}
      <View style={styles.bar}>
        <View style={styles.filters}>
          {FILTERS.map((f) => (
            <Pressable key={f} onPress={() => setFilter(f)} style={[styles.filter, filter === f && styles.filterOn]} accessibilityRole="tab" accessibilityState={{ selected: filter === f }}>
              <Text style={[styles.filterText, filter === f && { color: colors.text }]}>
                {f === 'all' ? `${t('physical.all')} ${rows.length}` : `${t(`shelf2.formats.${f}`)} ${rows.filter((r) => r.format === f).length}`}
              </Text>
            </Pressable>
          ))}
        </View>
        {me && rows.length ? (
          <Pressable testID="send-shelf" onPress={() => setSending(true)} style={styles.send} accessibilityRole="button" accessibilityLabel={t('send.button')}>
            <Ionicons name="paper-plane-outline" size={16} color={colors.text} />
          </Pressable>
        ) : null}
      </View>
      {shown.length === 0 ? (
        <Text style={[type.small, { paddingVertical: space.lg }]}>{mine ? t('shelf2.emptyMine') : t('shelf2.empty')}</Text>
      ) : (
        <ShelfView
          testID="physical-shelf"
          items={shown.flatMap((it) =>
            it.album
              ? [{
                  key: it.id,
                  cover: it.album.cover_thumb_url ?? it.album.cover_url,
                  title: it.album.title,
                  subtitle: it.album.artist_credit,
                  badge: t(`shelf2.formats.${it.format}`),
                  label: `${it.album.title}, ${t(`shelf2.formats.${it.format}`)}`,
                  onPress: () => router.push({ pathname: '/album/[id]', params: { id: it.album!.id } }),
                }]
              : [],
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  filters: { flex: 1, flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' },
  filter: { minHeight: 36, paddingHorizontal: space.md, borderRadius: radius.pill, backgroundColor: colors.surface, justifyContent: 'center' },
  filterOn: { backgroundColor: colors.surfaceAlt },
  filterText: { color: colors.textMuted, fontWeight: '600', fontSize: 13 },
  send: { width: 36, height: 36, borderRadius: 18, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
});

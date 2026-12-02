import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Cover } from '@/components/Cover';
import { Stars } from '@/components/Stars';
import { colors, space, type } from '@/theme';

export type DiaryRow = {
  id: string;
  listened_on: string;
  is_relisten: boolean;
  rating: number | null;
  listened_via: 'streaming' | 'vinyl' | 'cd' | 'cassette' | 'other' | null;
  album: { id: string; title: string; artist_credit: string; cover_thumb_url: string | null; cover_url: string | null } | null;
  // One review per listen at most, so PostgREST returns an object (or null), not a list.
  reviews?: { id: string } | { id: string }[] | null;
};

const VIA_ICON = { vinyl: 'disc', cd: 'disc-outline', cassette: 'recording-outline', streaming: 'radio-outline', other: 'musical-notes-outline' } as const;

/** The diary, grouped by month like the back of a ledger. */
export function DiaryList({ rows }: { rows: DiaryRow[] }) {
  const { i18n } = useTranslation();
  const monthOf = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(i18n.language, { month: 'long', year: 'numeric' });

  return (
    <View>
      {rows.map((r, i) => {
        const month = monthOf(r.listened_on);
        const showMonth = i === 0 || monthOf(rows[i - 1].listened_on) !== month;
        const day = Number(r.listened_on.slice(8, 10));
        return (
          <View key={r.id}>
            {showMonth ? <Text style={[type.label, styles.month]}>{month}</Text> : null}
            <Pressable
              disabled={!r.album}
              onPress={() => r.album && router.push({ pathname: '/album/[id]', params: { id: r.album.id } })}
              style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}
              accessibilityRole="button"
              accessibilityLabel={r.album ? `${r.album.title}, ${r.listened_on}` : r.listened_on}
            >
              <Text style={styles.day}>{day}</Text>
              <Cover uri={r.album?.cover_thumb_url ?? r.album?.cover_url} size={48} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.title} numberOfLines={1}>
                  {r.album?.title ?? '—'}
                </Text>
                <Text style={type.small} numberOfLines={1}>
                  {r.album?.artist_credit}
                </Text>
                <View style={styles.icons}>
                  <Stars value={r.rating} size={12} />
                  {r.is_relisten ? <Ionicons name="refresh" size={13} color={colors.textMuted} /> : null}
                  {r.listened_via ? <Ionicons name={VIA_ICON[r.listened_via]} size={13} color={colors.textMuted} /> : null}
                  {(Array.isArray(r.reviews) ? r.reviews.length > 0 : Boolean(r.reviews)) ? <Ionicons name="reader-outline" size={13} color={colors.textMuted} /> : null}
                </View>
              </View>
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  month: { marginTop: space.lg, marginBottom: space.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: colors.border },
  day: { width: 26, color: colors.text, fontSize: 18, fontWeight: '800', textAlign: 'center', fontVariant: ['tabular-nums'] },
  title: { color: colors.text, fontSize: 15, fontWeight: '600' },
  icons: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 14 },
});

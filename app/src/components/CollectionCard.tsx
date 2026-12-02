import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Cover } from '@/components/Cover';
import { colors, space, type } from '@/theme';

export type CollectionRow = {
  id: string;
  title: string;
  kind: 'custom' | 'listen_later';
  visibility: 'public' | 'unlisted' | 'private';
  items_count: number;
  collection_albums: { album: { cover_thumb_url: string | null; cover_url: string | null } | null }[];
};

/** A collection as a fanned stack of up to 4 covers, like sleeves on a shelf. */
export function CollectionCard({ c }: { c: CollectionRow }) {
  const { t } = useTranslation();
  const covers = c.collection_albums.slice(0, 4);
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/collection/[id]', params: { id: c.id } })}
      style={({ pressed }) => [styles.card, pressed && { opacity: 0.75 }]}
      accessibilityRole="button"
      accessibilityLabel={`${c.title}, ${t('collection.items', { count: c.items_count })}`}
    >
      <View style={styles.fan}>
        {[0, 1, 2, 3].map((i) => (
          <View key={i} style={[styles.sleeve, { left: i * 22, zIndex: 4 - i }]}>
            <Cover uri={covers[i]?.album?.cover_thumb_url ?? covers[i]?.album?.cover_url} size={64} />
          </View>
        ))}
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {c.kind === 'listen_later' ? <Ionicons name="time-outline" size={15} color={colors.accent} /> : null}
          <Text style={styles.title} numberOfLines={1}>
            {c.title}
          </Text>
        </View>
        <Text style={type.small}>
          {t('collection.items', { count: c.items_count })}
          {c.visibility !== 'public' ? ` · ${t(`collection.visibility.${c.visibility}`)}` : ''}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.textFaint} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, borderBottomWidth: 1, borderBottomColor: colors.border },
  fan: { width: 64 + 3 * 22, height: 64 },
  sleeve: { position: 'absolute', top: 0, shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 6, shadowOffset: { width: 3, height: 0 } },
  title: { color: colors.text, fontSize: 16, fontWeight: '700', flexShrink: 1 },
});

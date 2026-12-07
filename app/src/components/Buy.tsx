import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { openExternal } from '@/lib/platforms';
import { colors, radius, space, type } from '@/theme';

/** Bandcamp search link (Bandcamp has no open API): album or artist. */
export function bandcampUrl(artist: string, title?: string) {
  const q = encodeURIComponent([artist, title].filter(Boolean).join(' ').trim());
  return `https://bandcamp.com/search?q=${q}&item_type=${title ? 'a' : 'b'}`;
}

/** Where a record can be bought. Today only Bandcamp; later, the artist's own stores. */
export type Store = { name: string; url: string };

export function storesFor(artist: string, title: string): Store[] {
  return [{ name: 'Bandcamp', url: bandcampUrl(artist, title) }];
}

/** "Comprar": opens the store (one store → straight there). */
export function BuyButton({ stores }: { stores: Store[] }) {
  const { t } = useTranslation();
  const store = stores[0];
  if (!store) return null;
  return (
    <Pressable
      testID="buy-button"
      onPress={() => openExternal(store.url)}
      style={({ pressed }) => [styles.card, pressed && { opacity: 0.8 }]}
      accessibilityRole="link"
      accessibilityLabel={`${t('buy.title')} · ${store.name}`}
    >
      <View style={styles.icon}>
        <Ionicons name="bag-handle-outline" size={20} color={colors.accent} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.title}>{t('buy.title')}</Text>
        <Text style={type.small}>{t('buy.hint', { store: store.name })}</Text>
      </View>
      <Ionicons name="arrow-up-outline" size={16} color={colors.textMuted} style={{ transform: [{ rotate: '45deg' }] }} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  icon: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
  title: { color: colors.text, fontWeight: '700', fontSize: 15 },
});

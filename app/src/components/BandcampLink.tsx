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

/** "Apoya al artista": buy the record (digital or physical) on Bandcamp. */
export function BandcampLink({ artist, title }: { artist: string; title?: string }) {
  const { t } = useTranslation();
  return (
    <Pressable
      testID="bandcamp-link"
      onPress={() => openExternal(bandcampUrl(artist, title))}
      style={({ pressed }) => [styles.card, pressed && { opacity: 0.8 }]}
      accessibilityRole="link"
      accessibilityLabel={title ? t('bandcamp.album') : t('bandcamp.artist')}
    >
      <View style={styles.icon}>
        <Ionicons name="bag-handle-outline" size={20} color={colors.accent} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.title}>{title ? t('bandcamp.album') : t('bandcamp.artist')}</Text>
        <Text style={type.small}>{t('bandcamp.hint')}</Text>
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

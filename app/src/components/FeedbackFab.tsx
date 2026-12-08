import { Ionicons } from '@expo/vector-icons';
import { router, usePathname } from 'expo-router';
import { Pressable, StyleSheet, Text } from 'react-native';
import { useTranslation } from 'react-i18next';

import { colors, radius, space } from '@/theme';

/** Which feedback area a screen belongs to (preselected in the form). */
export function areaFor(path: string) {
  if (path === '/' || path === '') return 'home';
  if (path.startsWith('/search')) return 'add';
  if (path.startsWith('/artist')) return 'search';
  if (path.startsWith('/album')) return 'album';
  if (path.startsWith('/shelf') || path.startsWith('/collection')) return 'shelf';
  if (/^\/(me|u\/|settings|top4)/.test(path)) return 'profile';
  return 'other';
}

/**
 * Beta: floating "Comentarios" button over every tab, so testers can write the
 * moment something happens. Remembers the screen they were on.
 */
export function FeedbackFab({ bottom }: { bottom: number }) {
  const { t } = useTranslation();
  const path = usePathname();
  // A conversation has its own composer at the bottom; the button would cover "Enviar".
  if (/^\/inbox\/./.test(path)) return null;
  return (
    <Pressable
      testID="open-feedback"
      onPress={() => router.push({ pathname: '/feedback', params: { from: path } })}
      style={({ pressed }) => [styles.fab, { bottom }, pressed && { opacity: 0.8 }]}
      accessibilityRole="button"
      accessibilityLabel={t('feedback.title')}
      hitSlop={6}
    >
      <Ionicons name="chatbubble-ellipses" size={15} color={colors.accentText} />
      <Text style={styles.text}>{t('feedback.fab')}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fab: {
    position: 'absolute',
    right: space.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 34,
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 6,
  },
  text: { color: colors.accentText, fontWeight: '700', fontSize: 12 },
});

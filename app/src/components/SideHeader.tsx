import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { colors, space, type } from '@/theme';

/**
 * Onboarding progress as the two sides of a record: "Lado A · 1 de 2".
 * The mini sleeve fills panel by panel.
 */
export function SideHeader({ step, total = 2 }: { step: number; total?: number }) {
  const { t } = useTranslation();
  const side = String.fromCharCode(64 + step); // 1 → A, 2 → B
  const label = t('onboarding.side', { side, step, total });
  return (
    <View style={styles.row} accessibilityLabel={label}>
      <View style={styles.sleeve}>
        {Array.from({ length: total }, (_, i) => (
          <View key={i} style={[styles.panel, i < step && styles.filled, i === 0 && styles.first]} />
        ))}
      </View>
      <Text style={type.label}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  sleeve: { flexDirection: 'row', height: 18, borderRadius: 3, overflow: 'hidden', borderWidth: 1, borderColor: colors.border },
  panel: { width: 18, backgroundColor: colors.surface },
  first: { borderRightWidth: 1, borderRightColor: colors.bg },
  filled: { backgroundColor: colors.accent },
});

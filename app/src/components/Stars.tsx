import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { colors } from '@/theme';

// Ratings are stored as integers 1..10 (half stars): 7 = ★★★½.

type IconName = 'star' | 'star-half' | 'star-outline';

function iconFor(value: number, i: number): IconName {
  if (value >= (i + 1) * 2) return 'star';
  if (value === i * 2 + 1) return 'star-half';
  return 'star-outline';
}

export function starsLabel(value: number) {
  return (value / 2).toLocaleString(undefined, { maximumFractionDigits: 1 });
}

/** Read-only stars. */
export function Stars({ value, size = 14, color = colors.star }: { value: number | null | undefined; size?: number; color?: string }) {
  if (!value) return null;
  return (
    <View style={styles.row} accessibilityLabel={`${starsLabel(value)} ★`}>
      {[0, 1, 2, 3, 4].map((i) => {
        const name = iconFor(value, i);
        if (name === 'star-outline' && value < i * 2 + 1) return null; // compact: only filled/half stars
        return <Ionicons key={i} name={name} size={size} color={color} />;
      })}
    </View>
  );
}

/**
 * Tap the left half of a star for ½, the right half for a full star.
 * Tapping the current value again clears the rating.
 */
export function StarsInput({ value, onChange, size = 40 }: { value: number | null; onChange: (v: number | null) => void; size?: number }) {
  const { t } = useTranslation();
  const v = value ?? 0;
  return (
    <View style={{ gap: 6 }}>
      <View style={styles.row} accessibilityRole="adjustable" accessibilityLabel={t('log.ratingLabel', { value: v ? starsLabel(v) : '0' })}>
        {[0, 1, 2, 3, 4].map((i) => (
          <View key={i} style={{ width: size, height: size }}>
            <Ionicons name={iconFor(v, i)} size={size} color={v ? colors.star : colors.textFaint} />
            <View style={StyleSheet.absoluteFill}>
              <View style={{ flexDirection: 'row', flex: 1 }}>
                {[1, 2].map((half) => {
                  const target = i * 2 + half;
                  return (
                    <Pressable
                      key={half}
                      testID={`star-${target}`}
                      style={{ flex: 1 }}
                      hitSlop={{ top: 8, bottom: 8 }}
                      accessibilityRole="button"
                      accessibilityLabel={t('log.giveStars', { value: starsLabel(target) })}
                      onPress={() => onChange(target === v ? null : target)}
                    />
                  );
                })}
              </View>
            </View>
          </View>
        ))}
      </View>
      <Text style={{ color: colors.textMuted, fontSize: 13 }}>{v ? t('log.ratingValue', { value: starsLabel(v) }) : t('log.noRating')}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 2 },
});

import { Ionicons } from '@expo/vector-icons';
import { useMemo, useRef, useState } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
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
 * Drag across the stars (or tap) like Letterboxd: every half star is a step.
 * The whole row is one touch target, so the finger never has to hit a tiny
 * half-star. Screen readers get an adjustable control (swipe up/down).
 */
export function StarsInput({ value, onChange, size = 40 }: { value: number | null; onChange: (v: number | null) => void; size?: number }) {
  const { t } = useTranslation();
  const [preview, setPreview] = useState<number | null>(null);
  const widthRef = useRef(size * 5);
  const latest = useRef<number | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const toValue = (x: number) => Math.min(10, Math.max(1, Math.ceil((x / widthRef.current) * 10)));

  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false, // don't let the ScrollView steal the drag
        onPanResponderGrant: (e) => {
          latest.current = toValue(e.nativeEvent.locationX);
          setPreview(latest.current);
        },
        onPanResponderMove: (e) => {
          latest.current = toValue(e.nativeEvent.locationX);
          setPreview(latest.current);
        },
        onPanResponderRelease: () => {
          if (latest.current != null) onChangeRef.current(latest.current);
          setPreview(null);
        },
        onPanResponderTerminate: () => setPreview(null),
      }),
    [],
  );

  const shown = preview ?? value ?? 0;
  const label = shown ? t('log.ratingValue', { value: starsLabel(shown) }) : t('log.noRating');

  return (
    <View style={{ gap: 6 }}>
      <View style={styles.inputRow}>
        <View
          testID="stars-input"
          {...responder.panHandlers}
          onLayout={(e) => (widthRef.current = e.nativeEvent.layout.width)}
          style={[styles.row, { paddingVertical: 6 }, { cursor: 'pointer', userSelect: 'none', touchAction: 'none' } as object]}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={t('log.ratingLabel', { value: shown ? starsLabel(shown) : '0' })}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) => {
            const v = value ?? 0;
            if (e.nativeEvent.actionName === 'increment') onChange(Math.min(10, v + 1));
            if (e.nativeEvent.actionName === 'decrement') onChange(v <= 1 ? null : v - 1);
          }}
        >
          {[0, 1, 2, 3, 4].map((i) => (
            <View key={i} pointerEvents="none">
              <Ionicons name={iconFor(shown, i)} size={size} color={shown ? colors.star : colors.textFaint} />
            </View>
          ))}
        </View>
        {value && !preview ? (
          <Pressable onPress={() => onChange(null)} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('log.clearRating')}>
            <Ionicons name="close-circle" size={22} color={colors.textFaint} />
          </Pressable>
        ) : null}
      </View>
      <Text style={{ color: colors.textMuted, fontSize: 13 }}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});

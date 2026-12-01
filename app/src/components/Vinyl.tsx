import { StyleSheet, View } from 'react-native';

import { colors } from '@/theme';

// The B-Side mark: a record seen from above, label in accent orange.
export function Vinyl({ size = 120 }: { size?: number }) {
  const grooves = [0.92, 0.8, 0.68, 0.56];
  return (
    <View style={[styles.disc, { width: size, height: size, borderRadius: size / 2 }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {grooves.map((g) => (
        <View
          key={g}
          style={[styles.groove, { width: size * g, height: size * g, borderRadius: (size * g) / 2 }]}
        />
      ))}
      <View style={[styles.label, { width: size * 0.36, height: size * 0.36, borderRadius: size * 0.18 }]}>
        <View style={[styles.hole, { width: size * 0.05, height: size * 0.05, borderRadius: size * 0.025 }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  disc: { backgroundColor: '#111113', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border },
  groove: { position: 'absolute', borderWidth: 1, borderColor: '#1F1F23' },
  label: { backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  hole: { backgroundColor: colors.bg },
});

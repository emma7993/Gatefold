import { StyleSheet, View } from 'react-native';

import { colors } from '@/theme';

// A vinyl record seen from above: grooves + label in accent orange.
export function Record({ size = 120, label = colors.accent }: { size?: number; label?: string }) {
  const grooves = [0.94, 0.84, 0.74, 0.64, 0.54];
  return (
    <View
      style={[styles.disc, { width: size, height: size, borderRadius: size / 2 }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {grooves.map((g) => (
        <View key={g} style={[styles.groove, { width: size * g, height: size * g, borderRadius: (size * g) / 2 }]} />
      ))}
      {/* light sheen across the grooves */}
      <View style={[styles.sheen, { width: size * 0.9, height: size * 0.08, top: size * 0.3, borderRadius: size }]} />
      <View style={[styles.label, { width: size * 0.36, height: size * 0.36, borderRadius: size * 0.18, backgroundColor: label }]}>
        <View style={[styles.hole, { width: size * 0.045, height: size * 0.045, borderRadius: size * 0.0225 }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  disc: { backgroundColor: colors.vinyl, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  groove: { position: 'absolute', borderWidth: 1, borderColor: colors.groove },
  sheen: { position: 'absolute', backgroundColor: 'rgba(255,255,255,0.035)', transform: [{ rotate: '-28deg' }] },
  label: { alignItems: 'center', justifyContent: 'center' },
  hole: { backgroundColor: colors.bg },
});

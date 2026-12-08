import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useRef, type ReactNode } from 'react';
import { Animated, Easing, Platform, StyleSheet, View, type LayoutChangeEvent } from 'react-native';

import { colors, radius, space } from '@/theme';

const native = Platform.OS !== 'web';

/**
 * An opened gatefold: two panels joined by a spine crease. On mount it
 * unfolds from a half-closed "book" to flat, like opening the sleeve.
 */
export function Spread({ left, right, animate = true, playKey = 0 }: { left: ReactNode; right: ReactNode; animate?: boolean; playKey?: number }) {
  const p = useRef(new Animated.Value(animate ? 0 : 1)).current;
  const width = useRef(new Animated.Value(320)).current;

  useEffect(() => {
    if (!animate) return;
    p.setValue(0);
    const anim = Animated.timing(p, { toValue: 1, duration: 750, delay: 80, easing: Easing.out(Easing.cubic), useNativeDriver: native });
    anim.start();
    return () => anim.stop();
  }, [animate, p, playKey]);

  const onLayout = (e: LayoutChangeEvent) => width.setValue(e.nativeEvent.layout.width / 2);
  const half = width;
  const leftAngle = p.interpolate({ inputRange: [0, 1], outputRange: ['62deg', '0deg'] });
  const rightAngle = p.interpolate({ inputRange: [0, 1], outputRange: ['-62deg', '0deg'] });
  const shade = p.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] });
  const halfPos = Animated.multiply(half, 0.5);
  const halfNeg = Animated.multiply(half, -0.5);

  return (
    <View style={styles.wrap} onLayout={onLayout}>
      {/* left panel hinges on its right edge (the spine) */}
      <Animated.View
        style={[
          styles.panel,
          styles.leftPanel,
          { transform: [{ perspective: 900 }, { translateX: halfPos }, { rotateY: leftAngle }, { translateX: halfNeg }] },
        ]}
      >
        {left}
        <LinearGradient colors={['transparent', colors.spineDark]} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={[styles.crease, { right: 0 }]} />
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#000', opacity: shade }]} />
      </Animated.View>

      <View style={styles.spine} />

      {/* right panel hinges on its left edge */}
      <Animated.View
        style={[
          styles.panel,
          styles.rightPanel,
          { transform: [{ perspective: 900 }, { translateX: halfNeg }, { rotateY: rightAngle }, { translateX: halfPos }] },
        ]}
      >
        {right}
        <LinearGradient colors={[colors.spineDark, 'transparent']} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={[styles.crease, { left: 0 }]} />
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#000', opacity: shade }]} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row' },
  panel: { flex: 1, backgroundColor: colors.inner, padding: space.md, overflow: 'hidden', borderWidth: 1, borderColor: '#2A241D' },
  leftPanel: { borderTopLeftRadius: radius.md, borderBottomLeftRadius: radius.md, borderRightWidth: 0 },
  rightPanel: { borderTopRightRadius: radius.md, borderBottomRightRadius: radius.md, borderLeftWidth: 0 },
  spine: { width: 1, backgroundColor: colors.spineLight },
  crease: { position: 'absolute', top: 0, bottom: 0, width: 18 },
});

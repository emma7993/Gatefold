import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useRef, type ReactNode } from 'react';
import { Animated, Easing, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { Record } from '@/components/Record';
import { colors } from '@/theme';

const native = Platform.OS !== 'web';

/**
 * A gatefold record sleeve that opens on its spine.
 *
 *  closed:            open:
 *  ┌──────┐           ┌──────┬──────┐◯
 *  │cover │    →      │inside│inside│ record slides out
 *  └──────┘           │ left │right │
 *                     └──────┴──────┘
 *
 * The front cover is a flap hinged on its left edge (the spine). It swings
 * 180° to the left; past 90° we show its inside face (liner notes). The record
 * slides out of the right pocket once the sleeve is mostly open.
 *
 * Pass `progress` (0 closed → 1 open) to drive it, or `autoOpen` / `loop`.
 */
export function Gatefold({
  size = 150,
  progress,
  autoOpen = false,
  loop = false,
  delay = 250,
  front,
  insideLeft,
  insideRight,
  recordLabel,
  onPress,
  closedScale = 1,
  accessibilityLabel,
}: {
  size?: number;
  progress?: Animated.Value;
  autoOpen?: boolean;
  loop?: boolean;
  delay?: number;
  front?: ReactNode;
  insideLeft?: ReactNode;
  insideRight?: ReactNode;
  recordLabel?: string;
  onPress?: () => void;
  /** Show the closed cover larger; it shrinks into the open spread. */
  closedScale?: number;
  accessibilityLabel?: string;
}) {
  const internal = useRef(new Animated.Value(0)).current;
  const p = progress ?? internal;

  useEffect(() => {
    if (progress) return;
    if (loop) {
      const anim = Animated.loop(
        Animated.sequence([
          Animated.timing(p, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.cubic), useNativeDriver: native }),
          Animated.delay(350),
          Animated.timing(p, { toValue: 0, duration: 800, easing: Easing.inOut(Easing.cubic), useNativeDriver: native }),
          Animated.delay(250),
        ]),
      );
      anim.start();
      return () => anim.stop();
    }
    if (autoOpen) {
      const anim = Animated.sequence([
        Animated.delay(delay),
        Animated.timing(p, { toValue: 1, duration: 1300, easing: Easing.inOut(Easing.cubic), useNativeDriver: native }),
      ]);
      anim.start();
      return () => anim.stop();
    }
  }, [autoOpen, loop, delay, p, progress]);

  const S = size;
  const flapAngle = p.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '-180deg'] });
  const frontOpacity = p.interpolate({ inputRange: [0, 0.499, 0.5, 1], outputRange: [1, 1, 0, 0] });
  const insideOpacity = p.interpolate({ inputRange: [0, 0.499, 0.5, 1], outputRange: [0, 0, 1, 1] });
  // Shadow the flap casts on the inside while it is mid-swing.
  const castShadow = p.interpolate({ inputRange: [0, 0.25, 0.6, 1], outputRange: [0, 0.45, 0.15, 0] });
  const recordX = p.interpolate({ inputRange: [0, 0.55, 1], outputRange: [0, 0, S * 0.46], extrapolate: 'clamp' });
  const recordSpin = p.interpolate({ inputRange: [0, 0.55, 1], outputRange: ['0deg', '0deg', '120deg'] });
  // Keep the visible part centered: closed shows only the right half.
  const k = closedScale;
  const shiftX = p.interpolate({ inputRange: [0, 1], outputRange: [(-S / 2) * k, -S * 0.23] });
  const scale = p.interpolate({ inputRange: [0, 1], outputRange: [k, 1] });

  const content = (
    <Animated.View style={{ width: S * 2, height: S, transform: [{ translateX: shiftX }, { scale }] }}>
      {/* record, tucked in the right pocket */}
      <Animated.View
        style={{
          position: 'absolute',
          left: S + S * 0.04,
          top: S * 0.04,
          transform: [{ translateX: recordX }, { rotate: recordSpin }],
        }}
      >
        <Record size={S * 0.92} label={recordLabel} />
      </Animated.View>

      {/* inside right panel (the pocket) */}
      <View style={[styles.panel, { left: S, width: S, height: S }]}>
        {insideRight ?? <DefaultInsideRight size={S} />}
        <LinearGradient
          colors={[colors.spineDark, 'transparent']}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={[styles.crease, { width: S * 0.12 }]}
        />
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#000', opacity: castShadow }]} />
      </View>

      {/* the flap: front cover, inside-left on its back */}
      <Animated.View
        style={[
          styles.panel,
          {
            left: S,
            width: S,
            height: S,
            transform: [{ perspective: S * 8 }, { translateX: -S / 2 }, { rotateY: flapAngle }, { translateX: S / 2 }],
          },
        ]}
      >
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: frontOpacity }]}>
          {front ?? <DefaultFront size={S} />}
        </Animated.View>
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: insideOpacity, transform: [{ scaleX: -1 }] }]}>
          {insideLeft ?? <DefaultInsideLeft size={S} />}
          <LinearGradient
            colors={['transparent', colors.spineDark]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={[styles.crease, { right: 0, left: undefined, width: S * 0.12 }]}
          />
        </Animated.View>
      </Animated.View>
    </Animated.View>
  );

  return (
    <View
      style={{ width: S * 2, height: S * k, alignItems: 'center', justifyContent: 'center' }}
      accessibilityElementsHidden={!onPress}
      importantForAccessibility={onPress ? 'auto' : 'no-hide-descendants'}
    >
      {onPress ? (
        <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? 'Gatefold'}>
          {content}
        </Pressable>
      ) : (
        content
      )}
    </View>
  );
}

// Default artwork --------------------------------------------------------------

function DefaultFront({ size: S }: { size: number }) {
  return (
    <View style={[StyleSheet.absoluteFill, styles.front]}>
      {/* a big label circle bleeding off the top-right corner */}
      <View
        style={{
          position: 'absolute',
          width: S * 1.1,
          height: S * 1.1,
          borderRadius: S * 0.55,
          right: -S * 0.42,
          top: -S * 0.42,
          backgroundColor: colors.accent,
        }}
      />
      {[0.78, 0.56].map((r) => (
        <View
          key={r}
          style={{
            position: 'absolute',
            width: S * 1.1 * r,
            height: S * 1.1 * r,
            borderRadius: (S * 1.1 * r) / 2,
            right: -S * 0.42 + (S * 1.1 * (1 - r)) / 2,
            top: -S * 0.42 + (S * 1.1 * (1 - r)) / 2,
            borderWidth: 1,
            borderColor: 'rgba(11,11,12,0.35)',
          }}
        />
      ))}
      <Text style={[styles.frontTitle, { fontSize: S * 0.115, left: S * 0.09, bottom: S * 0.08 }]}>Gatefold</Text>
    </View>
  );
}

function DefaultInsideLeft({ size: S }: { size: number }) {
  // liner notes: a column of "text" lines
  const widths = [0.62, 0.8, 0.74, 0.5, 0, 0.7, 0.78, 0.66, 0.42];
  return (
    <View style={[StyleSheet.absoluteFill, styles.inside, { padding: S * 0.12, gap: S * 0.045 }]}>
      <View style={{ width: S * 0.3, height: S * 0.05, backgroundColor: colors.accent, borderRadius: 2 }} />
      {widths.map((w, i) => (
        <View key={i} style={{ width: S * w * 0.76, height: w ? 3 : S * 0.02, backgroundColor: w ? colors.innerLine : 'transparent', borderRadius: 2 }} />
      ))}
    </View>
  );
}

function DefaultInsideRight({ size: S }: { size: number }) {
  // the pocket opening (a curved slit) near the right edge
  return (
    <View style={[StyleSheet.absoluteFill, styles.inside]}>
      <View
        style={{
          position: 'absolute',
          right: S * 0.06,
          top: S * 0.18,
          width: S * 0.06,
          height: S * 0.64,
          borderRadius: S * 0.06,
          borderLeftWidth: 2,
          borderColor: colors.innerLine,
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { position: 'absolute', top: 0, borderRadius: 3, overflow: 'hidden' },
  front: { backgroundColor: colors.sleeve, borderWidth: 1, borderColor: '#25211C', borderRadius: 3, overflow: 'hidden' },
  inside: { backgroundColor: colors.inner },
  crease: { position: 'absolute', left: 0, top: 0, bottom: 0 },
  frontTitle: { position: 'absolute', color: colors.text, fontWeight: '800', letterSpacing: -0.5 },
});

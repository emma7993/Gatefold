import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { Cover } from '@/components/Cover';
import { colors, radius, space, type } from '@/theme';

export type ShelfItem = {
  key: string;
  cover: string | null;
  title: string;
  subtitle?: string;
  badge?: string;
  rank?: number;
  note?: string | null;
  label: string;
  onPress: () => void;
};

const PAD = 14;
const GAP = 12;

/** Small, stable "imperfections" per record so the shelf doesn't look like a grid. */
function lean(key: string) {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0;
  const r = ((h >>> 0) % 1000) / 1000; // 0..1
  return { rotate: `${((r - 0.5) * 2.4).toFixed(2)}deg`, shift: Math.round((r - 0.5) * 4) };
}

// Wood grain on a plank's front edge: thin lines of different weight.
const GRAIN = [0.18, 0.42, 0.55, 0.71, 0.86];

function Plank() {
  return (
    <View>
      {/* Top surface, seen slightly from above: lit from the front. */}
      <LinearGradient colors={['#3A2A1C', '#6B4E34', '#7A5A3D']} style={styles.plankTop} />
      {/* Front edge with grain. */}
      <LinearGradient colors={['#8A6644', '#5E432B', '#3E2B1B']} style={styles.plankFront}>
        {GRAIN.map((g, i) => (
          <View key={g} style={[styles.grain, { top: `${g * 100}%`, opacity: i % 2 ? 0.18 : 0.1 }]} />
        ))}
      </LinearGradient>
      {/* Shadow the plank casts on the back wall. */}
      <LinearGradient colors={['rgba(0,0,0,0.6)', 'rgba(0,0,0,0)']} style={styles.plankShadow} />
    </View>
  );
}

function columnsFor(width: number) {
  if (width >= 760) return 5;
  if (width >= 560) return 4;
  return 3;
}

/**
 * Records standing on wooden shelves: covers sit on a plank, their labels
 * hang under it. Used inside every collection (custom and physical).
 */
export function ShelfView({ items, testID }: { items: ShelfItem[]; testID?: string }) {
  const { width: screen } = useWindowDimensions();
  const [width, setWidth] = useState(Math.min(screen, 720) - 32);
  const cols = columnsFor(width);
  const tile = Math.floor((width - PAD * 2 - GAP * (cols - 1)) / cols);
  const rows: ShelfItem[][] = [];
  for (let i = 0; i < items.length; i += cols) rows.push(items.slice(i, i + cols));

  return (
    <View testID={testID} style={styles.wall} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {/* Back panel: warm light from above, darker towards the bottom and the sides. */}
      <LinearGradient colors={['#2A2018', '#1F1812', '#18120D']} style={StyleSheet.absoluteFill} />
      <LinearGradient colors={['rgba(0,0,0,0.45)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.45)']} locations={[0, 0.06, 0.94, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
      <View style={[styles.side, { left: 0 }]} />
      <View style={[styles.side, { right: 0 }]} />
      {rows.map((row, r) => (
        <View key={r} style={styles.level}>
          <View style={styles.row}>
            {row.map((it) => {
              const l = lean(it.key);
              return (
                <Pressable key={it.key} onPress={it.onPress} style={{ width: tile }} accessibilityRole="button" accessibilityLabel={it.label}>
                  <View style={[styles.sleeve, { width: tile, height: tile, transform: [{ translateX: l.shift }, { rotate: l.rotate }] }]}>
                    <Cover uri={it.cover} size={tile} radius={2} style={{ width: tile, height: tile }} />
                    {/* Light on the sleeve and its edge, like printed card stock. */}
                    <LinearGradient
                      pointerEvents="none"
                      colors={['rgba(255,255,255,0.16)', 'rgba(255,255,255,0)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.22)']}
                      locations={[0, 0.35, 0.7, 1]}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 1 }}
                      style={StyleSheet.absoluteFill}
                    />
                    <View pointerEvents="none" style={styles.sleeveEdge} />
                    {it.rank ? <Text style={styles.rank}>{it.rank}</Text> : null}
                    {it.badge ? <Text style={styles.badge}>{it.badge}</Text> : null}
                  </View>
                  {/* Where the record touches the wood. */}
                  <View style={styles.contact} />
                </Pressable>
              );
            })}
          </View>
          <Plank />
          <View style={[styles.row, styles.labels]}>
            {row.map((it) => (
              <Pressable key={it.key} onPress={it.onPress} style={{ width: tile, gap: 1 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                <Text style={styles.title} numberOfLines={1}>{it.title}</Text>
                {it.subtitle ? <Text style={[type.small, { fontSize: 12 }]} numberOfLines={1}>{it.subtitle}</Text> : null}
                {it.note ? <Text style={styles.note} numberOfLines={3}>“{it.note}”</Text> : null}
              </Pressable>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wall: {
    backgroundColor: '#1F1812',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: '#3A2A1C',
    paddingTop: space.lg,
    overflow: 'hidden',
  },
  side: { position: 'absolute', top: 0, bottom: 0, width: 6, backgroundColor: '#3E2B1B', borderColor: '#5E432B', borderLeftWidth: 1 },
  level: { marginBottom: space.md },
  row: { flexDirection: 'row', gap: GAP, paddingHorizontal: PAD, alignItems: 'flex-end' },
  sleeve: {
    borderRadius: 2,
    overflow: 'hidden',
    boxShadow: '4px 6px 12px rgba(0,0,0,0.6)',
    transformOrigin: 'bottom',
  },
  sleeveEdge: { position: 'absolute', right: 0, top: 0, bottom: 0, width: 2, backgroundColor: 'rgba(0,0,0,0.35)' },
  contact: { height: 3, marginTop: -2, marginHorizontal: 2, borderRadius: 2, backgroundColor: 'rgba(0,0,0,0.55)' },
  plankTop: { height: 7, marginTop: -1 },
  plankFront: { height: 14, borderTopWidth: 1, borderTopColor: '#A07A52', overflow: 'hidden' },
  grain: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: '#1A1009' },
  plankShadow: { height: 14 },
  labels: { alignItems: 'flex-start', paddingTop: 0, marginTop: -6 },
  title: { color: colors.text, fontSize: 13, fontWeight: '600' },
  note: { color: colors.textMuted, fontSize: 12, fontStyle: 'italic', marginTop: 2 },
  rank: { position: 'absolute', left: 6, top: 4, color: colors.text, fontWeight: '800', fontSize: 16, textShadowColor: '#000', textShadowRadius: 4 },
  badge: {
    position: 'absolute',
    right: 4,
    bottom: 4,
    backgroundColor: 'rgba(11,11,12,0.8)',
    color: colors.text,
    fontSize: 10,
    fontWeight: '700',
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 4,
    overflow: 'hidden',
  },
});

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
      {rows.map((row, r) => (
        <View key={r} style={styles.level}>
          <View style={styles.row}>
            {row.map((it) => (
              <Pressable key={it.key} onPress={it.onPress} style={{ width: tile }} accessibilityRole="button" accessibilityLabel={it.label}>
                <View style={[styles.sleeve, { width: tile, height: tile }]}>
                  <Cover uri={it.cover} size={tile} radius={2} style={{ width: tile, height: tile }} />
                  {it.rank ? <Text style={styles.rank}>{it.rank}</Text> : null}
                  {it.badge ? <Text style={styles.badge}>{it.badge}</Text> : null}
                </View>
              </Pressable>
            ))}
          </View>
          <View style={styles.plankTop} />
          <View style={styles.plankFront} />
          <View style={styles.plankShadow} />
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
    backgroundColor: colors.inner,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.innerLine,
    paddingTop: space.lg,
    overflow: 'hidden',
  },
  level: { marginBottom: space.md },
  row: { flexDirection: 'row', gap: GAP, paddingHorizontal: PAD, alignItems: 'flex-end' },
  sleeve: {
    borderRadius: 2,
    boxShadow: '0px 6px 10px rgba(0,0,0,0.55)',
  },
  plankTop: { height: 5, backgroundColor: '#4A3828', marginTop: -1 },
  plankFront: { height: 10, backgroundColor: '#2C2017', borderTopWidth: 1, borderTopColor: '#5A4533' },
  plankShadow: { height: 8, backgroundColor: 'rgba(0,0,0,0.35)' },
  labels: { alignItems: 'flex-start', paddingTop: space.xs },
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

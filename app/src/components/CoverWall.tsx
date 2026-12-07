import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, Pressable, StyleSheet, View } from 'react-native';

import { Cover } from '@/components/Cover';
import { supabase } from '@/lib/supabase';
import { colors, space } from '@/theme';

type WallAlbum = { id: string; title: string; artist_credit: string; cover_url: string | null; cover_thumb_url: string | null };

const COLUMNS = 3;
// Seconds for one column to travel the height of its own covers.
const SECONDS_PER_COVER = 4.5;

/**
 * The Add tab's resting state: three columns of covers drifting, the outer two
 * upwards and the middle one downwards. Tapping a cover opens the album.
 */
export function CoverWall() {
  const [albums, setAlbums] = useState<WallAlbum[]>([]);
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion).catch(() => {});
    supabase
      .from('albums')
      .select('id, title, artist_credit, cover_url, cover_thumb_url')
      .not('cover_url', 'is', null)
      .order('created_at', { ascending: false })
      .limit(60)
      .returns<WallAlbum[]>()
      .then(({ data }) => setAlbums(shuffle(data ?? [])));
  }, []);

  const columns = useMemo(() => {
    const out: WallAlbum[][] = Array.from({ length: COLUMNS }, () => []);
    albums.forEach((a, i) => out[i % COLUMNS].push(a));
    return out;
  }, [albums]);

  if (albums.length < COLUMNS) return null;

  return (
    <View style={styles.wall} testID="cover-wall">
      {columns.map((items, i) => (
        <WallColumn key={i} items={items} direction={i % 2 === 0 ? 'up' : 'down'} still={reduceMotion} />
      ))}
    </View>
  );
}

function WallColumn({ items, direction, still }: { items: WallAlbum[]; direction: 'up' | 'down'; still: boolean }) {
  const [height, setHeight] = useState(0); // height of one copy of the column
  // Progress 0 → 1 (Animated.loop resets the value to where it started, so the
  // value itself must always start at 0; the direction lives in the interpolation).
  const progress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!height || still) return;
    progress.setValue(0);
    const loop = Animated.loop(
      Animated.timing(progress, {
        toValue: 1,
        duration: items.length * SECONDS_PER_COVER * 1000,
        easing: Easing.linear,
        useNativeDriver: Platform.OS !== 'web',
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [height, still, items.length, progress]);

  const translateY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: direction === 'up' ? [0, -height || 0] : [-height || 0, 0],
  });

  const tile = (a: WallAlbum, copy: number) => (
    <Pressable
      key={`${copy}-${a.id}`}
      onPress={() => router.push({ pathname: '/album/[id]', params: { id: a.id } })}
      accessibilityRole="button"
      accessibilityLabel={`${a.title} — ${a.artist_credit}`}
      // The second copy only exists to make the loop seamless.
      accessibilityElementsHidden={copy === 1}
      importantForAccessibility={copy === 1 ? 'no-hide-descendants' : 'auto'}
      style={styles.tile}
    >
      <Cover uri={a.cover_thumb_url ?? a.cover_url} size={200} style={{ width: '100%', height: '100%' }} />
    </Pressable>
  );

  return (
    <View style={styles.column}>
      <Animated.View style={{ transform: [{ translateY }] }}>
        <View onLayout={(e) => setHeight(e.nativeEvent.layout.height)} style={styles.copy}>
          {items.map((a) => tile(a, 0))}
        </View>
        <View style={styles.copy}>{items.map((a) => tile(a, 1))}</View>
      </Animated.View>
    </View>
  );
}

function shuffle<T>(list: T[]) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const styles = StyleSheet.create({
  wall: { flex: 1, flexDirection: 'row', gap: space.sm, overflow: 'hidden', backgroundColor: colors.bg },
  column: { flex: 1, overflow: 'hidden' },
  // paddingBottom = gap so both copies are evenly spaced and the loop has no seam.
  copy: { gap: space.sm, paddingBottom: space.sm },
  tile: { width: '100%', aspectRatio: 1, borderRadius: 6, overflow: 'hidden' },
});

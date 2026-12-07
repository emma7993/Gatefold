import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { bandcampUrl } from '@/components/Buy';
import { Cover } from '@/components/Cover';
import { EmptyState, Screen } from '@/components/ui';
import { albumKey, openAlbum } from '@/lib/albums';
import { openExternal } from '@/lib/platforms';
import { supabase } from '@/lib/supabase';
import type { ArtistPage, SearchResult } from '@/lib/types';
import { colors, radius, space, type } from '@/theme';

// `mbid` is a MusicBrainz id or "dz-<Deezer id>".
export default function ArtistScreen() {
  const { t } = useTranslation();
  const { mbid } = useLocalSearchParams<{ mbid: string }>();
  const [page, setPage] = useState<ArtistPage | null>(null);
  const [failed, setFailed] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);
  const [openError, setOpenError] = useState(false);

  useEffect(() => {
    let active = true;
    supabase.functions.invoke<ArtistPage>('catalog-artist', { body: { mbid } }).then(({ data, error }) => {
      if (!active) return;
      if (error || !data?.artist) setFailed(true);
      else setPage(data);
    });
    return () => {
      active = false;
    };
  }, [mbid]);

  async function open(item: SearchResult) {
    const key = albumKey(item);
    setOpening(key);
    setOpenError(false);
    const id = await openAlbum(item);
    setOpening(null);
    if (!id) setOpenError(true);
  }

  if (failed) return <Screen><EmptyState title={t('artist.notFound')} /></Screen>;
  if (!page) {
    return (
      <Screen>
        <ActivityIndicator color={colors.accent} style={{ marginTop: space.xxl }} />
      </Screen>
    );
  }

  const { artist } = page;
  const years = artist.begin_year ? `${artist.begin_year}${artist.end_year ? `–${artist.end_year}` : ''}` : null;
  const fans = artist.fans ? new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(artist.fans) : null;
  const sections: [string, SearchResult[]][] = [
    [t('artist.albums'), page.albums],
    [t('artist.eps'), page.eps],
    [t('artist.singles'), page.singles ?? []],
  ];

  return (
    <Screen scroll style={{ gap: space.xl, paddingBottom: space.xxl * 2 }}>
      <Stack.Screen options={{ title: '' }} />
      <View style={styles.header}>
        {artist.picture ? (
          <Image source={{ uri: artist.picture }} style={styles.photo} contentFit="cover" transition={150} accessibilityIgnoresInvertColors />
        ) : (
          <View style={[styles.photo, styles.badge]}>
            <Ionicons name={artist.type === 'Group' ? 'people' : 'person'} size={34} color={colors.accent} />
          </View>
        )}
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={[type.display, { fontSize: 28 }]}>{artist.name}</Text>
          <Text style={type.small}>
            {[
              artist.type === 'Group' ? t('artist.group') : artist.type === 'Person' ? t('artist.person') : null,
              artist.area,
              years,
              fans ? t('artist.fans', { count: fans as unknown as number }) : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        </View>
      </View>

      {artist.genres?.length ? (
        <View style={styles.chips}>
          {artist.genres.map((g) => (
            <Text key={g} style={styles.chip}>
              {g}
            </Text>
          ))}
        </View>
      ) : null}

      <View style={styles.chips}>
        <Pressable testID="artist-bandcamp" onPress={() => openExternal(bandcampUrl(artist.name))} style={styles.linkChip} accessibilityRole="link">
          <Text style={styles.linkText}>Bandcamp</Text>
          <Ionicons name="search" size={13} color={colors.textMuted} />
        </Pressable>
      </View>

      {openError ? <Text style={[type.small, { color: colors.danger }]}>{t('search.importError')}</Text> : null}
      {sections.every(([, list]) => !list.length) ? <Text style={type.small}>{t('artist.empty')}</Text> : null}

      {sections.map(([title, list]) =>
        list.length ? (
          <View key={title} style={{ gap: space.md }}>
            <Text style={type.label}>{title}</Text>
            <View style={styles.grid}>
              {list.map((a) => (
                <AlbumTile key={albumKey(a)} item={a} loading={opening === albumKey(a)} disabled={opening !== null} onPress={() => open(a)} />
              ))}
            </View>
          </View>
        ) : null,
      )}
    </Screen>
  );
}

function AlbumTile({ item, loading, disabled, onPress }: { item: SearchResult; loading: boolean; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.tile, pressed && { opacity: 0.7 }]}
      accessibilityRole="button"
      accessibilityLabel={`${item.title}${item.year ? `, ${item.year}` : ''}`}
    >
      <View style={{ width: '100%', aspectRatio: 1 }}>
        <Cover uri={item.cover_thumb_url} size={200} style={{ width: '100%', height: '100%' }} />
        {loading ? (
          <View style={[StyleSheet.absoluteFill, styles.tileLoading]}>
            <ActivityIndicator color={colors.accent} />
          </View>
        ) : null}
      </View>
      <Text style={styles.tileTitle} numberOfLines={2}>
        {item.title}
      </Text>
      <Text style={type.small}>{item.year ?? ''}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
  photo: { width: 96, height: 96, borderRadius: 48, backgroundColor: colors.surface },
  badge: { borderWidth: 1, borderColor: colors.innerLine, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.inner },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  chip: {
    color: colors.textMuted,
    fontSize: 12,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.pill,
    paddingHorizontal: space.md,
    paddingVertical: 4,
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  tile: { width: '47%', gap: 4 },
  tileLoading: { backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' },
  tileTitle: { color: colors.text, fontSize: 15, fontWeight: '600', marginTop: 4 },
  linkChip: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border },
  linkText: { color: colors.text, fontSize: 14, fontWeight: '600' },
});

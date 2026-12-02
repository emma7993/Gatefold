import { Ionicons } from '@expo/vector-icons';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Platform as RNPlatform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useAuth } from '@/auth/AuthProvider';
import { Cover } from '@/components/Cover';
import { Gatefold } from '@/components/Gatefold';
import { Button, EmptyState, Screen } from '@/components/ui';
import { linksFor, openExternal } from '@/lib/platforms';
import { supabase } from '@/lib/supabase';
import type { AlbumDetail, AlbumLink, AlbumStats, Track } from '@/lib/types';
import { colors, radius, space, type } from '@/theme';

const native = RNPlatform.OS !== 'web';

export default function AlbumScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { profile } = useAuth();
  const { width } = useWindowDimensions();
  const [album, setAlbum] = useState<AlbumDetail | null>(null);
  const [missing, setMissing] = useState(false);
  const [open, setOpen] = useState(false);
  const progress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let active = true;
    supabase
      .from('albums')
      .select('*, album_links(platform, url, source, is_search_fallback), album_stats(*)')
      .eq('id', id)
      .maybeSingle<AlbumDetail>()
      .then(({ data }) => {
        if (!active) return;
        if (data) setAlbum(data);
        else setMissing(true);
      });
    return () => {
      active = false;
    };
  }, [id]);

  function toggle() {
    const next = !open;
    setOpen(next);
    Animated.timing(progress, {
      toValue: next ? 1 : 0,
      duration: next ? 1100 : 800,
      easing: Easing.inOut(Easing.cubic),
      useNativeDriver: native,
    }).start();
  }

  if (missing) return <Screen><EmptyState title={t('album.notFound')} /></Screen>;
  if (!album) {
    return (
      <Screen>
        <ActivityIndicator color={colors.accent} style={{ marginTop: space.xxl }} />
      </Screen>
    );
  }

  const stats: AlbumStats | null = Array.isArray(album.album_stats) ? album.album_stats[0] ?? null : album.album_stats;
  const links = linksFor(album.album_links ?? [], album.artist_credit, album.title);
  const preferred = profile?.preferred_platform ?? null;
  const primary = links.find((l) => l.platform === preferred) ?? null;
  const others = links.filter((l) => l !== primary);
  const year = album.release_date?.slice(0, 4);
  const totalMs = album.tracklist.reduce((sum, tr) => sum + (tr.length_ms ?? 0), 0);
  const S = Math.min(150, Math.floor((width - 32) / 2.5));

  return (
    <Screen scroll style={{ gap: space.xl, paddingBottom: space.xxl * 2 }}>
      <Stack.Screen options={{ title: '' }} />

      {/* The sleeve: the cover opens on its spine; inside, side A of the tracklist. */}
      <View style={{ alignItems: 'center', gap: space.sm }}>
        <Gatefold
          size={S}
          closedScale={1.55}
          progress={progress}
          onPress={toggle}
          accessibilityLabel={open ? t('album.tapToClose') : t('album.tapToOpen')}
          front={<Cover uri={album.cover_url ?? album.cover_thumb_url} size={S} radius={3} label={`${album.title} — ${album.artist_credit}`} />}
          insideLeft={<SideA size={S} tracks={album.tracklist} label={t('album.sideA')} />}
        />
        <Text style={[type.small, { color: colors.textFaint }]}>{open ? t('album.tapToClose') : t('album.tapToOpen')}</Text>
      </View>

      <View style={{ gap: space.xs }}>
        <Text style={[type.display, { fontSize: 28 }]}>{album.title}</Text>
        <Text style={[type.body, { color: colors.accent, fontWeight: '600', fontSize: 17 }]}>{album.artist_credit}</Text>
        <Text style={type.small}>
          {[
            year,
            t(`album.types.${album.primary_type}`),
            album.tracklist.length ? t('album.tracks', { count: album.tracklist.length }) : null,
            totalMs ? t('album.minutes', { count: Math.round(totalMs / 60000) }) : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </Text>
        {album.genres.length ? (
          <View style={styles.chips}>
            {album.genres.slice(0, 5).map((g) => (
              <Text key={g} style={styles.chip}>
                {g}
              </Text>
            ))}
          </View>
        ) : null}
      </View>

      {/* Listen */}
      <View style={{ gap: space.md }}>
        {primary ? (
          <Button
            testID="listen-primary"
            label={t(primary.is_search_fallback ? 'album.searchOn' : 'album.listenOn', { platform: t(`platforms.${primary.platform}`) })}
            onPress={() => openExternal(primary.url)}
            icon={<Ionicons name={primary.is_search_fallback ? 'search' : 'play'} size={18} color={colors.accentText} />}
          />
        ) : (
          <Text style={type.small}>{t('album.choosePlatform')}</Text>
        )}
        <View style={styles.platforms}>
          {others.map((l) => (
            <PlatformChip key={l.platform} link={l} label={t(`platforms.${l.platform}`)} />
          ))}
        </View>
      </View>

      {/* Ratings */}
      <View style={{ gap: space.md }}>
        <Text style={type.label}>{t('album.ratings')}</Text>
        {stats && stats.ratings_count > 0 ? <RatingsSummary stats={stats} countLabel={t('album.ratingsCount', { count: stats.ratings_count })} /> : <Text style={type.small}>{t('album.noRatings')}</Text>}
        {stats && stats.collectors_count > 0 ? <Text style={type.small}>{t('album.collectors', { count: stats.collectors_count })}</Text> : null}
      </View>

      {/* Tracklist */}
      {album.tracklist.length ? (
        <View style={{ gap: space.sm }}>
          <Text style={type.label}>{t('album.tracklist')}</Text>
          <Tracklist tracks={album.tracklist} discLabel={(n) => t('album.disc', { n })} />
        </View>
      ) : null}

      <Text style={[type.small, { color: colors.textFaint, fontSize: 12 }]}>{t('album.credits')}</Text>
    </Screen>
  );
}

function PlatformChip({ link, label }: { link: AlbumLink; label: string }) {
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      onPress={() => openExternal(link.url)}
      style={({ pressed }) => [styles.platformChip, pressed && { opacity: 0.7 }]}
    >
      <Text style={styles.platformText}>{label}</Text>
      <Ionicons name={link.is_search_fallback ? 'search' : 'arrow-up-outline'} size={13} color={colors.textMuted} style={link.is_search_fallback ? undefined : { transform: [{ rotate: '45deg' }] }} />
    </Pressable>
  );
}

function RatingsSummary({ stats, countLabel }: { stats: AlbumStats; countLabel: string }) {
  const avg = stats.ratings_sum / stats.ratings_count / 2;
  const max = Math.max(...stats.ratings_hist, 1);
  return (
    <View style={styles.ratings}>
      <View style={{ gap: 2 }}>
        <Text style={{ color: colors.text, fontSize: 34, fontWeight: '800' }}>{avg.toFixed(1)}</Text>
        <Text style={{ color: colors.star, fontSize: 14 }}>{'★'.repeat(Math.round(avg))}</Text>
        <Text style={type.small}>{countLabel}</Text>
      </View>
      <View style={styles.histogram} accessibilityLabel={countLabel}>
        {stats.ratings_hist.map((n, i) => (
          <View key={i} style={[styles.bar, { height: 4 + (n / max) * 52, backgroundColor: n ? colors.accent : colors.surfaceAlt }]} />
        ))}
      </View>
    </View>
  );
}

function Tracklist({ tracks, discLabel }: { tracks: Track[]; discLabel: (n: number) => string }) {
  const multiDisc = new Set(tracks.map((t) => t.disc)).size > 1;
  return (
    <View>
      {tracks.map((tr, i) => (
        <View key={`${tr.disc}-${tr.pos}`}>
          {multiDisc && (i === 0 || tracks[i - 1].disc !== tr.disc) ? <Text style={[type.label, { marginTop: space.md }]}>{discLabel(tr.disc)}</Text> : null}
          <View style={styles.track}>
            <Text style={styles.trackNo}>{tr.number}</Text>
            <Text style={styles.trackTitle} numberOfLines={2}>
              {tr.title}
            </Text>
            <Text style={styles.trackLen}>{formatLength(tr.length_ms)}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

/** Inside-left panel of the sleeve: side A, liner-notes style. */
function SideA({ size: S, tracks, label }: { size: number; tracks: Track[]; label: string }) {
  const fs = Math.max(8, S * 0.058);
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.inner, padding: S * 0.1, gap: S * 0.022 }]}>
      <Text style={{ color: colors.accent, fontSize: fs, fontWeight: '800', letterSpacing: 1 }}>{label.toUpperCase()}</Text>
      {tracks.slice(0, Math.ceil(Math.min(tracks.length, 18) / 2)).map((tr) => (
        <Text key={`${tr.disc}-${tr.pos}`} numberOfLines={1} style={{ color: colors.textMuted, fontSize: fs }}>
          {tr.number}. {tr.title}
        </Text>
      ))}
    </View>
  );
}

function formatLength(ms: number | null) {
  if (!ms) return '';
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, marginTop: space.sm },
  chip: {
    color: colors.textMuted,
    fontSize: 12,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.pill,
    paddingHorizontal: space.md,
    paddingVertical: 4,
    overflow: 'hidden',
  },
  platforms: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  platformChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: space.lg,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  platformText: { color: colors.text, fontSize: 14, fontWeight: '600' },
  ratings: { flexDirection: 'row', alignItems: 'flex-end', gap: space.xl },
  histogram: { flex: 1, flexDirection: 'row', alignItems: 'flex-end', gap: 3, height: 56 },
  bar: { flex: 1, borderRadius: 2 },
  track: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: 44,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  trackNo: { width: 24, color: colors.textFaint, fontSize: 14, textAlign: 'right' },
  trackTitle: { flex: 1, color: colors.text, fontSize: 16 },
  trackLen: { color: colors.textFaint, fontSize: 14, fontVariant: ['tabular-nums'] },
});

import { Ionicons } from '@expo/vector-icons';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Platform as RNPlatform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useAuth } from '@/auth/AuthProvider';
import { bandcampUrl, BuyButton, storesFor } from '@/components/Buy';
import { Cover } from '@/components/Cover';
import { Gatefold } from '@/components/Gatefold';
import { ReviewCard, type ReviewRow } from '@/components/ReviewCard';
import { SendToFriend } from '@/components/SendToFriend';
import { publicUrl } from '@/lib/shareCard';
import { shareLink } from '@/lib/shareLink';
import { Stars, StarsInput } from '@/components/Stars';
import { Button, EmptyState, Screen } from '@/components/ui';
import { ensureAlbumId } from '@/lib/albums';
import { friendlyError } from '@/lib/errors';
import { linksFor, openExternal } from '@/lib/platforms';
import { supabase } from '@/lib/supabase';
import type { AlbumDetail, AlbumStats, Track } from '@/lib/types';
import { colors, radius, space, type } from '@/theme';

const native = RNPlatform.OS !== 'web';

export default function AlbumScreen() {
  const { t } = useTranslation();
  // `dz-<deezer id>` opens straight from search while the album is imported;
  // title/artist/cover are a preview shown until it lands.
  const { id: routeId, title: previewTitle, artist: previewArtist, cover: previewCover } = useLocalSearchParams<{ id: string; title?: string; artist?: string; cover?: string }>();
  const pendingDeezer = routeId?.startsWith('dz-') ? Number(routeId.slice(3)) : null;
  const [id, setId] = useState<string | null>(pendingDeezer ? null : routeId);
  const { profile, session } = useAuth();
  const me = session?.user.id;
  const { width } = useWindowDimensions();
  const [album, setAlbum] = useState<AlbumDetail | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    if (!pendingDeezer) {
      setId(routeId);
      return;
    }
    let live = true;
    ensureAlbumId({ deezer_id: pendingDeezer }).then((real) => {
      if (!live) return;
      if (real) setId(real);
      else setMissing(true);
    });
    return () => {
      live = false;
    };
  }, [routeId, pendingDeezer]);
  const [open, setOpen] = useState(false);
  const progress = useRef(new Animated.Value(0)).current;
  const [myRating, setMyRating] = useState<number | null>(null);
  const [timesListened, setTimesListened] = useState(0);
  const [mine, setMine] = useState<{ collections: string[]; inQueue: boolean; formats: string[]; reviewed: boolean } | null>(null);
  const [queueBusy, setQueueBusy] = useState(false);
  const [reviews, setReviews] = useState<ReviewRow[]>([]);
  const [liked, setLiked] = useState<Set<string>>(new Set());
  const [rateError, setRateError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [copied, setCopied] = useState(false);
  async function onShare() {
    if (!album) return;
    const r = await shareLink(publicUrl(`/album/${album.id}`), `${album.title} — ${album.artist_credit}`);
    if (r === 'copied') {
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    }
  }

  // Reload whenever the screen comes back into focus (e.g. after logging a listen).
  const load = useCallback(async () => {
    if (!id) return;
    // The album, its reviews and my state don't depend on each other: ask at once.
    const albumQ = supabase
      .from('albums')
      .select('*, album_links(platform, url, source, is_search_fallback), album_stats(*), album_artists(position, artist:artists(mbid, deezer_id, name))')
      .eq('id', id)
      .maybeSingle<AlbumDetail>();
    const reviewsQ = supabase
      .from('reviews')
      .select('id, body, likes_count, comments_count, created_at, author:profiles!reviews_user_id_fkey(username, display_name, avatar_url), listen:listens(rating, listened_on, is_relisten)')
      .eq('album_id', id)
      .order('likes_count', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(10)
      .returns<ReviewRow[]>();
    const stateQ = me ? supabase.rpc('album_state', { p_album_id: id }) : null;

    const { data } = await albumQ;
    if (!data) {
      setMissing(true);
      return;
    }
    setAlbum(data);

    const { data: revs } = await reviewsQ;
    setReviews(revs ?? []);

    if (me && stateQ) {
      const ids = (revs ?? []).map((r) => r.id);
      const [{ data: st }, { data: likes }] = await Promise.all([
        stateQ,
        ids.length ? supabase.from('review_likes').select('review_id').eq('user_id', me).in('review_id', ids) : Promise.resolve({ data: [] as { review_id: string }[] }),
      ]);
      const state = st as {
        rating: number | null;
        review: { id: string } | null;
        listens: number;
        formats: string[];
        collections: { title: string; kind: string; has_album: boolean }[];
      } | null;
      const cols = Array.isArray(state?.collections) ? state.collections : [];
      setMyRating(state?.rating ?? null);
      setTimesListened(state?.listens ?? 0);
      setMine(
        state && !Array.isArray(state)
          ? {
              collections: cols.filter((c) => c.kind === 'custom' && c.has_album).map((c) => c.title),
              inQueue: cols.some((c) => c.kind === 'listen_later' && c.has_album),
              formats: Array.isArray(state.formats) ? state.formats : [],
              reviewed: Boolean(state.review),
            }
          : null,
      );
      setLiked(new Set((likes ?? []).map((l) => l.review_id)));
    }
  }, [id, me]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  async function rate(value: number | null) {
    if (!me) return;
    const previous = myRating;
    setMyRating(value);
    setRateError(null);
    const { error } =
      value === null
        ? await supabase.from('ratings').delete().eq('user_id', me).eq('album_id', id)
        : await supabase.from('ratings').upsert({ user_id: me, album_id: id, value }, { onConflict: 'user_id,album_id' });
    if (error) {
      setMyRating(previous);
      setRateError(friendlyError(error));
      return;
    }
    load();
  }

  // "Calificar más tarde": in/out of "Por escuchar" with one tap.
  async function toggleQueue() {
    if (!mine) return;
    setQueueBusy(true);
    const { error } = await supabase.rpc('save_album', { p_album_id: id, p_listen_later: !mine.inQueue });
    setQueueBusy(false);
    if (error) setRateError(friendlyError(error));
    load();
  }

  async function toggleLike(reviewId: string) {
    if (!me) return;
    const isLiked = liked.has(reviewId);
    setLiked((prev) => {
      const next = new Set(prev);
      if (isLiked) next.delete(reviewId);
      else next.add(reviewId);
      return next;
    });
    setReviews((prev) => prev.map((r) => (r.id === reviewId ? { ...r, likes_count: r.likes_count + (isLiked ? -1 : 1) } : r)));
    const { error } = isLiked
      ? await supabase.from('review_likes').delete().eq('user_id', me).eq('review_id', reviewId)
      : await supabase.from('review_likes').insert({ user_id: me, review_id: reviewId });
    if (error) load();
  }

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
    const P = Math.round(Math.min(150, Math.floor((width - 32) / 2.5)) * 1.55);
    return (
      <Screen scroll style={{ gap: space.xl }}>
        {previewTitle ? (
          <View style={{ gap: space.lg }} testID="album-preview">
            <View style={{ alignItems: 'center' }}>
              <Cover uri={previewCover ?? null} size={P} radius={3} label={previewTitle} />
            </View>
            <View style={{ gap: space.xs }}>
              <Text style={[type.display, { fontSize: 28 }]}>{previewTitle}</Text>
              {previewArtist ? <Text style={[type.body, { color: colors.accent, fontWeight: '600', fontSize: 17 }]}>{previewArtist}</Text> : null}
            </View>
          </View>
        ) : null}
        <ActivityIndicator color={colors.accent} style={{ marginTop: previewTitle ? 0 : space.xxl }} />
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
  const firstArtist = [...(album.album_artists ?? [])].sort((a, b) => a.position - b.position).find((x) => x.artist?.mbid || x.artist?.deezer_id)?.artist;
  const mainArtist = firstArtist ? { mbid: firstArtist.mbid ?? `dz-${firstArtist.deezer_id}` } : undefined;

  return (
    <Screen scroll style={{ gap: space.xl, paddingBottom: space.xxl * 2 }}>
      <Stack.Screen
        options={{
          title: '',
          headerRight: () => (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.sm }}>
              <Pressable testID="share-album" onPress={onShare} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('album.share')}>
                <Ionicons name="share-outline" size={22} color={colors.text} />
              </Pressable>
              {me ? (
                <Pressable testID="send-album" onPress={() => setSending(true)} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('send.button')}>
                  <Ionicons name="paper-plane-outline" size={22} color={colors.text} />
                </Pressable>
              ) : null}
            </View>
          ),
        }}
      />
      {copied ? (
        <View style={styles.copiedToast} pointerEvents="none" testID="album-link-copied">
          <Text style={styles.copiedText}>{t('album.linkCopied')}</Text>
        </View>
      ) : null}
      <SendToFriend subject={sending ? { kind: 'album', id: album.id, title: `${album.title} — ${album.artist_credit}` } : null} onClose={() => setSending(false)} />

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
        <Pressable
          disabled={!mainArtist}
          onPress={() => mainArtist && router.push({ pathname: '/artist/[mbid]', params: { mbid: mainArtist.mbid } })}
          accessibilityRole="link"
          hitSlop={6}
        >
          <Text style={[type.body, { color: colors.accent, fontWeight: '600', fontSize: 17 }]}>{album.artist_credit}</Text>
        </Pressable>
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

      {/* Collect */}
      <View style={{ gap: space.sm }}>
        <Button
          testID="add-to-collection"
          label={mine && (mine.collections.length || mine.formats.length) ? t('add.inCollection') : t('add.title')}
          onPress={() => router.push({ pathname: '/add-to-collection', params: { albumId: album.id } })}
          icon={<Ionicons name="albums" size={18} color={colors.accentText} />}
        />
        <Button
          testID="write-review"
          variant="secondary"
          label={mine?.reviewed ? t('writeReview.buttonEdit') : t('writeReview.button')}
          onPress={() => router.push({ pathname: '/write-review', params: { albumId: album.id } })}
          icon={<Ionicons name="create-outline" size={18} color={colors.text} />}
        />
        <Button
          testID="rate-later"
          variant="secondary"
          label={mine?.inQueue ? `✓ ${t('add.inQueue')}` : t('add.rateLater')}
          onPress={toggleQueue}
          loading={queueBusy}
          icon={mine?.inQueue ? undefined : <Ionicons name="time-outline" size={18} color={colors.text} />}
        />
        {mine && (mine.collections.length || mine.formats.length) ? (
          <Text style={type.small} testID="mine-status">
            {[
              mine.collections.length ? t('add.alreadyIn', { list: mine.collections.join(', ') }) : null,
              mine.formats.length ? t('add.onShelf', { list: mine.formats.map((f) => t(`shelf2.formats.${f}`)).join(', ') }) : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        ) : null}
      </View>

      {/* Listen */}
      <View style={{ gap: space.md }}>
        {primary ? (
          <Button
            testID="listen-primary"
            variant="secondary"
            label={t(primary.is_search_fallback ? 'album.searchOn' : 'album.listenOn', { platform: t(`platforms.${primary.platform}`) })}
            onPress={() => openExternal(primary.url)}
            icon={<Ionicons name={primary.is_search_fallback ? 'search' : 'play'} size={18} color={colors.text} />}
          />
        ) : (
          <Text style={type.small}>{t('album.choosePlatform')}</Text>
        )}
        <View style={styles.platforms}>
          {others.map((l) => (
            <PlatformChip key={l.platform} url={l.url} search={l.is_search_fallback} label={t(`platforms.${l.platform}`)} />
          ))}
          <PlatformChip url={bandcampUrl(album.artist_credit, album.title)} search label="Bandcamp" />
        </View>
        <BuyButton stores={storesFor(album.artist_credit, album.title)} />
      </View>

      {/* My listen */}
      <View style={styles.mine}>
        <Text style={type.label}>{t('log.rating')}</Text>
        <StarsInput value={myRating} onChange={rate} size={36} />
        {rateError ? <Text style={[type.small, { color: colors.danger }]}>{rateError}</Text> : null}
        {timesListened ? <Text style={type.small}>{t('log.timesListened', { count: timesListened })}</Text> : null}
      </View>

      {/* Ratings */}
      <View style={{ gap: space.md }}>
        <Text style={type.label}>{t('album.ratings')}</Text>
        {stats && stats.ratings_count > 0 ? <RatingsSummary stats={stats} countLabel={t('album.ratingsCount', { count: stats.ratings_count })} /> : <Text style={type.small}>{t('album.noRatings')}</Text>}
        {stats && stats.collectors_count > 0 ? <Text style={type.small}>{t('album.collectors', { count: stats.collectors_count })}</Text> : null}
      </View>

      {/* Reviews */}
      <View>
        <Text style={type.label}>{t('reviews.title')}</Text>
        {reviews.length ? (
          reviews.map((r) => <ReviewCard key={r.id} review={r} liked={liked.has(r.id)} onToggleLike={me ? () => toggleLike(r.id) : undefined} />)
        ) : (
          <Text style={[type.small, { marginTop: space.sm }]}>{t('reviews.empty')}</Text>
        )}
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

function PlatformChip({ url, search, label }: { url: string; search: boolean; label: string }) {
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      onPress={() => openExternal(url)}
      style={({ pressed }) => [styles.platformChip, pressed && { opacity: 0.7 }]}
    >
      <Text style={styles.platformText}>{label}</Text>
      <Ionicons name={search ? 'search' : 'arrow-up-outline'} size={13} color={colors.textMuted} style={search ? undefined : { transform: [{ rotate: '45deg' }] }} />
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
        <Stars value={Math.max(1, Math.round(avg * 2))} size={15} />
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
  copiedToast: { position: 'absolute', top: space.sm, alignSelf: 'center', zIndex: 10, backgroundColor: colors.text, paddingHorizontal: space.lg, paddingVertical: space.sm, borderRadius: 999 },
  copiedText: { color: colors.bg, fontWeight: '700' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, marginTop: space.sm },
  mine: { gap: space.md, padding: space.lg, borderRadius: radius.lg, backgroundColor: colors.inner, borderWidth: 1, borderColor: colors.innerLine },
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

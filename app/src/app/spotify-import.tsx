import { Ionicons } from '@expo/vector-icons';
import { router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useAuth } from '@/auth/AuthProvider';
import { Cover } from '@/components/Cover';
import { Button, Screen, Section } from '@/components/ui';
import { albumKey, openAlbum } from '@/lib/albums';
import { track } from '@/lib/analytics';
import { friendlyError } from '@/lib/errors';
import { readSpotifyFiles, sameName, type SpotifySummary } from '@/lib/spotifyImport';
import { supabase } from '@/lib/supabase';
import type { ArtistHit, SearchAll, SearchResult } from '@/lib/types';
import { colors, radius, space, type } from '@/theme';

const PRIVACY_URL = 'https://www.spotify.com/account/privacy/';
const MAX_FAVOURITES = 50;

async function search(q: string): Promise<SearchAll | null> {
  const { data } = await supabase.functions.invoke<SearchAll>('catalog-search', { body: { q } });
  return data ?? null;
}

/** Run a few searches at a time (gentle with the search rate limit). */
async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) {
        const k = i++;
        out[k] = await fn(items[k]);
      }
    }),
  );
  return out;
}

/** Importar desde Spotify: your export is read here, on your device. */
export default function SpotifyImport() {
  const { t } = useTranslation();
  const { session } = useAuth();
  const me = session?.user.id;
  const [reading, setReading] = useState(false);
  const [summary, setSummary] = useState<SpotifySummary | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [albums, setAlbums] = useState<(SearchResult | null)[] | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  function choose() {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.zip,.json,application/zip,application/json';
    input.multiple = true;
    input.onchange = async () => {
      const files = Array.from(input.files ?? []);
      if (!files.length) return;
      setReading(true);
      setError(null);
      setSaved(null);
      try {
        const data = await Promise.all(files.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) })));
        const s = await readSpotifyFiles(data);
        if (!s.artists.length) {
          setError(t('spotify.nothing'));
          setSummary(null);
        } else {
          setSummary(s);
          setPicked(new Set(s.artists.slice(0, 15).map((a) => a.name)));
          track('spotify_import', { step: 'read', artists: s.artists.length, albums: s.albums.length, hours: s.hours });
        }
      } catch {
        setError(t('spotify.unreadable'));
      }
      setReading(false);
    };
    input.click();
  }

  // Find the albums they played most in our catalog (covers, and a tap opens them).
  useEffect(() => {
    if (!summary?.albums.length) return setAlbums(null);
    let live = true;
    setAlbums(null);
    pool(summary.albums.slice(0, 12), 3, async (a) => {
      const r = await search(`${a.artist} ${a.album}`).catch(() => null);
      return r?.albums.find((x) => sameName(x.artist_credit, a.artist)) ?? null;
    }).then((list) => live && setAlbums(list));
    return () => {
      live = false;
    };
  }, [summary]);

  async function save() {
    if (!me || !summary) return;
    setSaving(true);
    setError(null);
    try {
      const names = summary.artists.filter((a) => picked.has(a.name)).map((a) => a.name);
      const found = await pool(names, 3, async (name) => {
        const r = await search(name).catch(() => null);
        return r?.artists.find((x) => sameName(x.name, name)) ?? null;
      });
      const { data: current } = await supabase.from('user_taste').select('artists').eq('user_id', me).maybeSingle<{ artists: ArtistHit[] }>();
      const merged = [...(current?.artists ?? [])];
      let added = 0;
      for (const a of found) {
        if (!a || merged.some((m) => m.deezer_id === a.deezer_id)) continue;
        merged.push({ deezer_id: a.deezer_id, name: a.name, picture: a.picture } as ArtistHit);
        added++;
      }
      const { error: e } = await supabase.from('user_taste').upsert({ user_id: me, artists: merged.slice(0, MAX_FAVOURITES) });
      if (e) throw e;
      setSaved(added);
      track('spotify_import', { step: 'saved', artists: added });
    } catch (e) {
      setError(friendlyError(e));
    }
    setSaving(false);
  }

  const toggle = (name: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(name)) n.delete(name);
      else n.add(name);
      return n;
    });

  return (
    <Screen scroll style={{ gap: space.lg, paddingBottom: space.xxl * 2 }}>
      <Stack.Screen options={{ title: t('spotify.title') }} />
      <Text style={[type.body, { color: colors.textMuted }]}>{t('spotify.intro')}</Text>

      {!summary ? (
        <Section title={t('spotify.howTitle')}>
          {[1, 2, 3, 4].map((n) => (
            <View key={n} style={styles.step}>
              <Text style={styles.stepNum}>{n}</Text>
              <Text style={[type.body, { flex: 1 }]}>{t(`spotify.step${n}`)}</Text>
            </View>
          ))}
          <Button variant="secondary" icon={<Ionicons name="open-outline" size={18} color={colors.text} />} label={t('spotify.openSpotify')} onPress={() => Linking.openURL(PRIVACY_URL)} />
        </Section>
      ) : null}

      {Platform.OS === 'web' ? (
        <Button testID="spotify-pick" label={summary ? t('spotify.pickAgain') : t('spotify.pick')} icon={<Ionicons name="cloud-upload-outline" size={18} color={summary ? colors.text : colors.accentText} />} onPress={choose} loading={reading} variant={summary ? 'secondary' : 'primary'} />
      ) : (
        <Text style={[type.small, { textAlign: 'center' }]}>{t('spotify.webOnly')}</Text>
      )}
      <Text style={[type.small, { textAlign: 'center' }]}>
        <Ionicons name="lock-closed-outline" size={12} color={colors.textMuted} /> {t('spotify.private')}
      </Text>
      {error ? <Text style={[type.small, { color: colors.danger }]}>{error}</Text> : null}

      {summary ? (
        <>
          <Text style={type.title} testID="spotify-summary">
            {t('spotify.summary', { hours: summary.hours.toLocaleString(), count: summary.artists.length })}
          </Text>

          <Section title={t('spotify.artistsTitle')}>
            <Text style={type.small}>{t('spotify.artistsHint')}</Text>
            <View style={styles.chips}>
              {summary.artists.map((a) => {
                const on = picked.has(a.name);
                return (
                  <Pressable key={a.name} onPress={() => toggle(a.name)} style={[styles.chip, on && styles.chipOn]} accessibilityRole="checkbox" accessibilityState={{ checked: on }} testID={`spotify-artist-${a.name}`}>
                    {on ? <Ionicons name="checkmark" size={14} color={colors.accentText} /> : null}
                    <Text style={[styles.chipText, on && { color: colors.accentText }]}>{a.name}</Text>
                  </Pressable>
                );
              })}
            </View>
            {saved !== null ? (
              <View style={{ gap: space.sm }}>
                <Text style={[type.body, { color: colors.success }]} testID="spotify-saved">
                  {t('spotify.saved', { count: saved })}
                </Text>
                <Button variant="secondary" label={t('spotify.seeRecs')} onPress={() => router.replace('/')} />
              </View>
            ) : (
              <Button testID="spotify-save" label={t('spotify.save', { count: picked.size })} onPress={save} loading={saving} disabled={!picked.size} />
            )}
          </Section>

          {summary.albums.length ? (
            <Section title={t('spotify.albumsTitle')}>
              <Text style={type.small}>{t('spotify.albumsHint')}</Text>
              {!albums ? <ActivityIndicator color={colors.accent} /> : null}
              {albums
                ? summary.albums.slice(0, 12).map((a, i) => {
                    const hit = albums[i];
                    if (!hit) return null;
                    return (
                      <Pressable
                        key={`${a.artist}-${a.album}`}
                        style={styles.album}
                        onPress={async () => {
                          setOpening(albumKey(hit));
                          await openAlbum(hit);
                          setOpening(null);
                        }}
                        accessibilityRole="button"
                        testID={`spotify-album-${i}`}
                      >
                        <Cover uri={hit.cover_thumb_url ?? hit.cover_url} size={52} radius={radius.sm} />
                        <View style={{ flex: 1 }}>
                          <Text style={styles.albumTitle} numberOfLines={1}>
                            {hit.title}
                          </Text>
                          <Text style={type.small} numberOfLines={1}>
                            {hit.artist_credit} · {t('spotify.hoursPlayed', { count: Math.max(1, Math.round(a.minutes / 60)) })}
                          </Text>
                        </View>
                        {opening === albumKey(hit) ? <ActivityIndicator color={colors.accent} /> : <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />}
                      </Pressable>
                    );
                  })
                : null}
            </Section>
          ) : summary.files ? (
            <Text style={type.small}>{t('spotify.noAlbums')}</Text>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  step: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start' },
  stepNum: { width: 24, height: 24, borderRadius: 12, backgroundColor: colors.surfaceAlt, color: colors.text, textAlign: 'center', lineHeight: 24, fontWeight: '700', fontSize: 13 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: space.md, paddingVertical: 7, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { color: colors.text, fontSize: 14, fontWeight: '600' },
  album: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.xs },
  albumTitle: { color: colors.text, fontSize: 15, fontWeight: '700' },
});

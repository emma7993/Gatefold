import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Avatar } from '@/components/Avatar';
import { Cover } from '@/components/Cover';
import { CoverWall } from '@/components/CoverWall';
import { Screen } from '@/components/ui';
import { albumKey, openAlbum, type AlbumPreview, type AlbumRef } from '@/lib/albums';
import { track } from '@/lib/analytics';
import { supabase } from '@/lib/supabase';
import type { ArtistHit, Profile, SearchAll, SearchResult, TrackHit } from '@/lib/types';
import { colors, radius, space, type } from '@/theme';

type Filter = 'all' | 'albums' | 'artists' | 'tracks' | 'users' | 'collections';
const FILTERS: Filter[] = ['all', 'albums', 'artists', 'tracks', 'users', 'collections'];
type UserRow = Pick<Profile, 'id' | 'username' | 'display_name' | 'avatar_url' | 'is_private'>;
type CollectionHit = { id: string; title: string; items_count: number; owner: { username: string | null } | null };

const EMPTY: SearchAll = { top: null, artists: [], albums: [], tracks: [] };

export default function Search() {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [music, setMusic] = useState<SearchAll>(EMPTY);
  const [users, setUsers] = useState<UserRow[]>([]);
  const [collections, setCollections] = useState<CollectionHit[]>([]);
  const [focused, setFocused] = useState(false);
  const [loading, setLoading] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);
  const searchTrack = useRef<ReturnType<typeof setTimeout> | null>(null);

  // One query feeds every section; music, users and collections load in parallel.
  useEffect(() => {
    const query = q.trim().replace(/^@/, '');
    setError(null);
    if (query.length < 2) {
      setMusic(EMPTY);
      setUsers([]);
      setCollections([]);
      setLoading(false);
      return;
    }
    const id = ++requestId.current;
    setLoading(true);
    const handle = setTimeout(async () => {
      const safe = query.replace(/[%_,()]/g, ' ');
      const [m, u, c] = await Promise.all([
        supabase.functions.invoke<SearchAll>('catalog-search', { body: { q: query } }),
        supabase
          .from('profiles')
          .select('id, username, display_name, avatar_url, is_private')
          .not('username', 'is', null)
          .or(`username.ilike.%${safe}%,display_name.ilike.%${safe}%`)
          .limit(20)
          .returns<UserRow[]>(),
        supabase
          .from('collections')
          .select('id, title, items_count, owner:profiles!collections_owner_id_fkey(username)')
          .eq('visibility', 'public')
          .eq('kind', 'custom')
          .ilike('title', `%${safe}%`)
          .limit(20)
          .returns<CollectionHit[]>(),
      ]);
      if (id !== requestId.current) return;
      setMusic(m.data && !m.error ? { ...EMPTY, ...m.data } : EMPTY);
      // One event per finished search (not per keystroke); the text isn't stored.
      if (searchTrack.current) clearTimeout(searchTrack.current);
      searchTrack.current = setTimeout(() => track('search', { found: Boolean(m.data?.albums?.length || m.data?.artists?.length || u.data?.length) }), 2000);
      setUsers(u.data ?? []);
      setCollections(c.data ?? []);
      setLoading(false);
    }, 250);
    return () => clearTimeout(handle);
  }, [q]);

  const open = useCallback(
    async (ref: AlbumRef & AlbumPreview) => {
      const key = albumKey(ref);
      setOpening(key);
      setError(null);
      const id = await openAlbum(ref);
      setOpening(null);
      if (!id) setError(t('search.importError'));
    },
    [t],
  );

  const openArtist = (a: ArtistHit) => router.push({ pathname: '/artist/[mbid]', params: { mbid: `dz-${a.deezer_id}` } });
  const query = q.trim();
  const hasQuery = query.length >= 2;
  const nothing = hasQuery && !loading && !music.top && !music.albums.length && !music.artists.length && !music.tracks.length && !users.length && !collections.length;

  const albumRow = (a: SearchResult) => (
    <Row
      key={albumKey(a)}
      testID={`album-${albumKey(a)}`}
      onPress={() => open(a)}
      loading={opening === albumKey(a)}
      left={<Cover uri={a.cover_thumb_url} size={52} />}
      title={a.title}
      subtitle={[t(`search.kind.${a.primary_type === 'ep' ? 'ep' : a.primary_type === 'single' ? 'single' : 'album'}`), a.artist_credit, a.year].filter(Boolean).join(' · ')}
    />
  );
  const trackRow = (tr: TrackHit) => (
    <Row
      key={`t${tr.deezer_id}`}
      onPress={() => open({ deezer_id: tr.album.deezer_id, title: tr.album.title, artist_credit: tr.artist, cover_thumb_url: tr.album.cover_thumb_url })}
      loading={opening === `dz${tr.album.deezer_id}`}
      left={<Cover uri={tr.album.cover_thumb_url} size={52} />}
      title={tr.title}
      subtitle={`${t('search.kind.track')} · ${tr.artist} · ${tr.album.title}`}
    />
  );
  const artistRow = (a: ArtistHit) => (
    <Row
      key={`a${a.deezer_id}`}
      testID={`artist-${a.deezer_id}`}
      onPress={() => openArtist(a)}
      left={<ArtistPic uri={a.picture} size={52} />}
      title={a.name}
      subtitle={`${t('search.kind.artist')}${a.fans ? ` · ${t('search.fans', { count: compact(a.fans) as unknown as number })}` : ''}`}
    />
  );
  const userRow = (u: UserRow) => (
    <Row
      key={u.id}
      onPress={() => router.push({ pathname: '/u/[username]', params: { username: u.username! } })}
      left={<Avatar url={u.avatar_url} name={u.display_name || u.username} size={52} />}
      title={u.display_name || u.username || ''}
      subtitle={`@${u.username}${u.is_private ? ' · 🔒' : ''}`}
    />
  );
  const collectionRow = (c: CollectionHit) => (
    <Row
      key={c.id}
      onPress={() => router.push({ pathname: '/collection/[id]', params: { id: c.id } })}
      left={<View style={styles.collectionIcon}><Ionicons name="albums" size={22} color={colors.accent} /></View>}
      title={c.title}
      subtitle={[c.owner?.username ? `@${c.owner.username}` : null, t('collection.items', { count: c.items_count })].filter(Boolean).join(' · ')}
    />
  );

  const section = (title: string, f: Filter, items: ReactNode[], max: number) =>
    items.length ? (
      <View style={{ gap: 2 }} key={f}>
        <View style={styles.sectionHead}>
          <Text style={styles.sectionTitle}>{title}</Text>
          {items.length > max ? (
            <Pressable onPress={() => setFilter(f)} hitSlop={10} accessibilityRole="button">
              <Text style={styles.seeAll}>{t('search.seeAll')}</Text>
            </Pressable>
          ) : null}
        </View>
        {items.slice(0, max)}
      </View>
    ) : null;

  const top = music.top;

  return (
    <Screen style={{ paddingBottom: 0, gap: space.md }}>
      {!hasQuery && !focused ? <Text style={type.title}>{t('add.tabTitle')}</Text> : null}
      <View style={styles.searchBox}>
        <Ionicons name="search" size={18} color={colors.textMuted} />
        <TextInput
          testID="search-input"
          value={q}
          onChangeText={setQ}
          placeholder={t('search.hint')}
          placeholderTextColor={colors.textFaint}
          selectionColor={colors.accent}
          style={[styles.input, { outlineStyle: 'none' } as object]}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          clearButtonMode="while-editing"
          onFocus={() => setFocused(true)}
          // Delay: a tap on the scan option below must land before it hides.
          onBlur={() => setTimeout(() => setFocused(false), 250)}
          accessibilityLabel={t('search.hint')}
        />
        {loading ? <ActivityIndicator size="small" color={colors.textMuted} /> : null}
        <Pressable onPress={() => router.push('/scan')} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('add.scan')}>
          <Ionicons name="barcode-outline" size={22} color={colors.text} />
        </Pressable>
      </View>

      {hasQuery ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, alignItems: 'center', paddingVertical: 2 }} style={{ flexGrow: 0, flexShrink: 0, minHeight: 40 }}>
          {FILTERS.map((f) => (
            <Pressable
              key={f}
              testID={`filter-${f}`}
              onPress={() => setFilter(f)}
              accessibilityRole="tab"
              accessibilityState={{ selected: filter === f }}
              style={[styles.chip, filter === f && styles.chipOn]}
            >
              <Text style={[styles.chipText, filter === f && { color: colors.accentText }]}>{t(`search.filters.${f}`)}</Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}

      {error ? <Text style={[type.small, { color: colors.danger }]}>{error}</Text> : null}

      {!hasQuery ? (
        focused ? (
          <View style={{ gap: space.sm }}>
            <Pressable
              testID="search-scan"
              onPress={() => router.push('/scan')}
              style={({ pressed }) => [styles.scanRow, pressed && { opacity: 0.7 }]}
              accessibilityRole="button"
            >
              <View style={styles.scanIcon}>
                <Ionicons name="barcode-outline" size={24} color={colors.accentText} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.rowTitle}>{t('add.scan')}</Text>
                <Text style={type.small}>{t('add.scanHint')}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
            </Pressable>
            <Text style={type.small}>{t('add.searchHint')}</Text>
          </View>
        ) : (
          <CoverWall />
        )
      ) : (
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: space.xl, paddingBottom: space.xxl * 2 }}>
          {nothing ? <Text style={type.small}>{t('search.noResults', { q: query })}</Text> : null}

          {filter === 'all' ? (
            <>
              {top ? (
                <View style={{ gap: space.sm }}>
                  <Text style={styles.sectionTitle}>{t('search.top')}</Text>
                  <Pressable
                    testID="top-result"
                    style={({ pressed }) => [styles.topCard, pressed && { opacity: 0.8 }]}
                    onPress={() => (top.kind === 'artist' ? openArtist(top.item) : top.kind === 'album' ? open(top.item) : open({ deezer_id: top.item.album.deezer_id }))}
                    accessibilityRole="button"
                  >
                    {top.kind === 'artist' ? (
                      <ArtistPic uri={top.item.picture} size={96} />
                    ) : (
                      <Cover uri={top.kind === 'album' ? top.item.cover_thumb_url : top.item.album.cover_thumb_url} size={96} />
                    )}
                    <Text style={styles.topTitle} numberOfLines={2}>
                      {top.kind === 'artist' ? top.item.name : top.item.title}
                    </Text>
                    <View style={styles.topMeta}>
                      <Text style={styles.kindPill}>{t(`search.kind.${top.kind === 'album' ? (top.item.primary_type === 'ep' ? 'ep' : 'album') : top.kind}`)}</Text>
                      <Text style={type.small} numberOfLines={1}>
                        {top.kind === 'artist' ? (top.item.fans ? t('search.fans', { count: compact(top.item.fans) as unknown as number }) : '') : top.kind === 'album' ? top.item.artist_credit : top.item.artist}
                      </Text>
                    </View>
                    {opening && (top.kind === 'album' ? opening === albumKey(top.item) : top.kind === 'track' && opening === `dz${top.item.album.deezer_id}`) ? (
                      <ActivityIndicator color={colors.accent} style={{ position: 'absolute', right: space.lg, top: space.lg }} />
                    ) : null}
                  </Pressable>
                </View>
              ) : null}
              {section(t('search.filters.tracks'), 'tracks', music.tracks.map(trackRow), 4)}
              {music.artists.length ? (
                <View style={{ gap: space.sm }}>
                  <View style={styles.sectionHead}>
                    <Text style={styles.sectionTitle}>{t('search.filters.artists')}</Text>
                  </View>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.lg }}>
                    {music.artists.slice(0, 8).map((a) => (
                      <Pressable key={a.deezer_id} onPress={() => openArtist(a)} style={styles.artistBubble} accessibilityRole="button" accessibilityLabel={a.name}>
                        <ArtistPic uri={a.picture} size={96} />
                        <Text style={styles.bubbleName} numberOfLines={2}>
                          {a.name}
                        </Text>
                      </Pressable>
                    ))}
                  </ScrollView>
                </View>
              ) : null}
              {section(t('search.filters.albums'), 'albums', music.albums.map(albumRow), 6)}
              {section(t('search.filters.users'), 'users', users.map(userRow), 3)}
              {section(t('search.filters.collections'), 'collections', collections.map(collectionRow), 3)}
            </>
          ) : filter === 'albums' ? (
            <View>{music.albums.map(albumRow)}</View>
          ) : filter === 'artists' ? (
            <View>{music.artists.map(artistRow)}</View>
          ) : filter === 'tracks' ? (
            <View>{music.tracks.map(trackRow)}</View>
          ) : filter === 'users' ? (
            <View>{users.length ? users.map(userRow) : !loading ? <Text style={type.small}>{t('search.noResults', { q: query })}</Text> : null}</View>
          ) : (
            <View>{collections.length ? collections.map(collectionRow) : !loading ? <Text style={type.small}>{t('search.noResults', { q: query })}</Text> : null}</View>
          )}
        </ScrollView>
      )}
    </Screen>
  );
}

function compact(n: number) {
  return new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(n);
}

function ArtistPic({ uri, size }: { uri: string | null; size: number }) {
  return uri ? (
    <Image source={{ uri }} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.surface }} contentFit="cover" transition={120} />
  ) : (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name="person" size={size * 0.4} color={colors.textMuted} />
    </View>
  );
}

function Row({ left, title, subtitle, onPress, loading, testID }: { left: ReactNode; title: string; subtitle: string; onPress: () => void; loading?: boolean; testID?: string }) {
  return (
    <Pressable testID={testID} onPress={onPress} style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]} accessibilityRole="button" accessibilityLabel={`${title}, ${subtitle}`}>
      {left}
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.rowTitle} numberOfLines={1}>
          {title}
        </Text>
        <Text style={type.small} numberOfLines={1}>
          {subtitle}
        </Text>
      </View>
      {loading ? <ActivityIndicator color={colors.accent} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.pill,
    paddingHorizontal: space.lg,
    minHeight: 48,
  },
  input: { flex: 1, color: colors.text, fontSize: 16, paddingVertical: space.md },
  chip: { minHeight: 34, paddingHorizontal: space.lg, borderRadius: radius.pill, backgroundColor: colors.surfaceAlt, justifyContent: 'center' },
  chipOn: { backgroundColor: colors.accent },
  chipText: { color: colors.text, fontWeight: '600', fontSize: 13 },
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: space.xs },
  sectionTitle: { color: colors.text, fontSize: 20, fontWeight: '800', letterSpacing: -0.3 },
  seeAll: { color: colors.textMuted, fontWeight: '600', fontSize: 13 },
  topCard: { backgroundColor: colors.surface, borderRadius: radius.md, padding: space.lg, gap: space.md },
  topTitle: { color: colors.text, fontSize: 26, fontWeight: '800', letterSpacing: -0.5 },
  topMeta: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  kindPill: { backgroundColor: colors.bg, color: colors.text, fontWeight: '700', fontSize: 12, paddingHorizontal: space.md, paddingVertical: 4, borderRadius: radius.pill, overflow: 'hidden' },
  scanRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.surface, borderRadius: radius.md, padding: space.md },
  scanIcon: { width: 48, height: 48, borderRadius: radius.sm, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 6, minHeight: 60 },
  rowTitle: { color: colors.text, fontSize: 16, fontWeight: '600' },
  artistBubble: { width: 104, alignItems: 'center', gap: 6 },
  bubbleName: { color: colors.text, fontSize: 13, fontWeight: '600', textAlign: 'center' },
  collectionIcon: { width: 52, height: 52, borderRadius: radius.sm, backgroundColor: colors.inner, alignItems: 'center', justifyContent: 'center' },
});

import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Avatar } from '@/components/Avatar';
import { Cover } from '@/components/Cover';
import { Screen } from '@/components/ui';
import { openAlbum } from '@/lib/albums';
import { supabase } from '@/lib/supabase';
import type { Album, ArtistResult, Profile, SearchResult } from '@/lib/types';
import { colors, radius, space, type } from '@/theme';

type Mode = 'albums' | 'artists' | 'users';
type PersonRow = Pick<Profile, 'id' | 'username' | 'display_name' | 'avatar_url' | 'is_private'>;

export default function Search() {
  const { t } = useTranslation();
  const [mode, setMode] = useState<Mode>('albums');
  const [q, setQ] = useState('');
  const [albums, setAlbums] = useState<SearchResult[]>([]);
  const [people, setPeople] = useState<PersonRow[]>([]);
  const [artists, setArtists] = useState<ArtistResult[]>([]);
  const [recent, setRecent] = useState<Album[]>([]);
  const [loading, setLoading] = useState(false);
  const [degraded, setDegraded] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);

  const loadRecent = useCallback(async () => {
    const { data } = await supabase
      .from('albums')
      .select('id, mbid, title, artist_credit, release_date, cover_url, cover_thumb_url')
      .order('created_at', { ascending: false })
      .limit(12)
      .returns<Album[]>();
    setRecent(data ?? []);
  }, []);

  useEffect(() => {
    loadRecent();
  }, [loadRecent]);

  // Debounced search; stale responses are ignored.
  useEffect(() => {
    const query = q.trim().replace(/^@/, '');
    setError(null);
    if (query.length < 2) {
      setAlbums([]);
      setPeople([]);
      setArtists([]);
      setLoading(false);
      return;
    }
    const id = ++requestId.current;
    setLoading(true);
    const handle = setTimeout(async () => {
      if (mode === 'albums') {
        const { data, error: fnError } = await supabase.functions.invoke<{ results: SearchResult[]; degraded?: boolean }>('catalog-search', {
          body: { q: query },
        });
        if (id !== requestId.current) return;
        setAlbums(fnError ? [] : (data?.results ?? []));
        setDegraded(Boolean(data?.degraded) || Boolean(fnError));
      } else if (mode === 'artists') {
        const { data, error: fnError } = await supabase.functions.invoke<{ results: ArtistResult[]; degraded?: boolean }>('catalog-search', {
          body: { q: query, type: 'artists' },
        });
        if (id !== requestId.current) return;
        setArtists(fnError ? [] : (data?.results ?? []));
        setDegraded(Boolean(data?.degraded) || Boolean(fnError));
      } else {
        const safe = query.replace(/[%_,()]/g, ' ');
        const { data } = await supabase
          .from('profiles')
          .select('id, username, display_name, avatar_url, is_private')
          .not('username', 'is', null)
          .or(`username.ilike.%${safe}%,display_name.ilike.%${safe}%`)
          .limit(20)
          .returns<PersonRow[]>();
        if (id !== requestId.current) return;
        setPeople(data ?? []);
      }
      setLoading(false);
    }, 380);
    return () => clearTimeout(handle);
  }, [q, mode]);

  async function onAlbumPress(r: SearchResult) {
    if (r.id) {
      router.push({ pathname: '/album/[id]', params: { id: r.id } });
      return;
    }
    setOpening(r.mbid);
    setError(null);
    const id = await openAlbum(r);
    setOpening(null);
    if (!id) {
      setError(t('search.importError'));
      return;
    }
    setAlbums((prev) => prev.map((a) => (a.mbid === r.mbid ? { ...a, id } : a)));
    loadRecent();
  }

  const query = q.trim();
  const showRecent = mode === 'albums' && query.length < 2;

  return (
    <Screen style={{ paddingBottom: 0, gap: space.md }}>
      <View style={styles.searchBox}>
        <Ionicons name="search" size={18} color={colors.textMuted} />
        <TextInput
          testID="search-input"
          value={q}
          onChangeText={setQ}
          placeholder={t('search.placeholder')}
          placeholderTextColor={colors.textFaint}
          selectionColor={colors.accent}
          style={styles.input}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          clearButtonMode="while-editing"
          accessibilityLabel={t('search.placeholder')}
        />
        {loading ? <ActivityIndicator size="small" color={colors.textMuted} /> : null}
      </View>

      <View style={styles.segment} accessibilityRole="tablist">
        {(['albums', 'artists', 'users'] as const).map((m) => (
          <Pressable
            key={m}
            accessibilityRole="tab"
            accessibilityState={{ selected: mode === m }}
            onPress={() => setMode(m)}
            style={[styles.segmentItem, mode === m && styles.segmentActive]}
          >
            <Text style={[styles.segmentText, mode === m && { color: colors.text }]}>{t(`search.${m}`)}</Text>
          </Pressable>
        ))}
      </View>

      {error ? <Text style={[type.small, { color: colors.danger }]}>{error}</Text> : null}
      {mode !== 'users' && degraded && query.length >= 2 ? <Text style={type.small}>{t('search.degraded')}</Text> : null}

      {showRecent ? (
        <FlatList
          key="recent"
          data={recent}
          numColumns={3}
          keyExtractor={(a) => a.id}
          columnWrapperStyle={{ gap: space.sm }}
          contentContainerStyle={{ gap: space.sm, paddingBottom: space.xl }}
          ListHeaderComponent={<Text style={[type.label, { marginBottom: space.xs }]}>{t('search.recent')}</Text>}
          ListEmptyComponent={<Text style={type.small}>{t('search.recentEmpty')}</Text>}
          renderItem={({ item }) => (
            <Pressable
              style={{ flex: 1 / 3 }}
              onPress={() => router.push({ pathname: '/album/[id]', params: { id: item.id } })}
              accessibilityRole="button"
              accessibilityLabel={`${item.title} — ${item.artist_credit}`}
            >
              <View style={{ aspectRatio: 1, width: '100%' }}>
                <Cover uri={item.cover_thumb_url ?? item.cover_url} size={200} style={{ width: '100%', height: '100%' }} />
              </View>
            </Pressable>
          )}
        />
      ) : mode === 'albums' ? (
        <FlatList
          key="albums"
          data={albums}
          keyExtractor={(a) => a.mbid}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: space.xl }}
          ListEmptyComponent={!loading && query.length >= 2 ? <Text style={type.small}>{t('search.noResults', { q: query })}</Text> : undefined}
          renderItem={({ item }) => (
            <Pressable
              testID={`album-result-${item.mbid}`}
              onPress={() => onAlbumPress(item)}
              disabled={opening !== null}
              style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}
              accessibilityRole="button"
              accessibilityLabel={`${item.title} — ${item.artist_credit}`}
            >
              <Cover uri={item.cover_thumb_url} size={56} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.rowTitle} numberOfLines={1}>
                  {item.title}
                </Text>
                <Text style={type.small} numberOfLines={1}>
                  {[item.artist_credit, item.year, item.primary_type === 'ep' ? 'EP' : null].filter(Boolean).join(' · ')}
                </Text>
              </View>
              {opening === item.mbid ? (
                <ActivityIndicator color={colors.accent} />
              ) : (
                <Ionicons name="chevron-forward" size={18} color={colors.textFaint} />
              )}
            </Pressable>
          )}
        />
      ) : mode === 'artists' ? (
        <FlatList
          key="artists"
          data={artists}
          keyExtractor={(a) => a.mbid}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: space.xl }}
          ListEmptyComponent={
            !loading ? (
              <Text style={type.small}>{query.length >= 2 ? t('search.noResults', { q: query }) : t('search.artistsHint')}</Text>
            ) : undefined
          }
          renderItem={({ item }) => (
            <Pressable
              testID={`artist-result-${item.mbid}`}
              onPress={() => router.push({ pathname: '/artist/[mbid]', params: { mbid: item.mbid } })}
              style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}
              accessibilityRole="button"
              accessibilityLabel={item.name}
            >
              <View style={styles.artistIcon}>
                <Ionicons name={item.type === 'Group' ? 'people' : 'person'} size={20} color={colors.textMuted} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.rowTitle} numberOfLines={1}>
                  {item.name}
                </Text>
                <Text style={type.small} numberOfLines={1}>
                  {[item.country, item.begin_year ? t('search.since', { year: item.begin_year }) : null, item.disambiguation].filter(Boolean).join(' · ')}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textFaint} />
            </Pressable>
          )}
        />
      ) : (
        <FlatList
          key="people"
          data={people}
          keyExtractor={(p) => p.id}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: space.xl }}
          ListEmptyComponent={
            !loading ? (
              <Text style={type.small}>{query.length >= 2 ? t('search.noResults', { q: query }) : t('search.usersHint')}</Text>
            ) : undefined
          }
          renderItem={({ item }) => (
            <Pressable
              onPress={() => router.push({ pathname: '/u/[username]', params: { username: item.username! } })}
              style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}
              accessibilityRole="button"
            >
              <Avatar url={item.avatar_url} name={item.display_name || item.username} size={44} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.rowTitle} numberOfLines={1}>
                  {item.display_name || item.username}
                </Text>
                <Text style={type.small}>
                  @{item.username}
                  {item.is_private ? ' · 🔒' : ''}
                </Text>
              </View>
            </Pressable>
          )}
        />
      )}
    </Screen>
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
  // outlineStyle: hide the browser's focus box on web (the pill already shows focus)
  input: { flex: 1, color: colors.text, fontSize: 16, paddingVertical: space.md, outlineStyle: 'none' } as object,
  segment: { flexDirection: 'row', backgroundColor: colors.surface, borderRadius: radius.pill, padding: 4, alignSelf: 'flex-start' },
  segmentItem: { paddingHorizontal: space.lg, paddingVertical: space.sm, borderRadius: radius.pill, minHeight: 36, justifyContent: 'center' },
  segmentActive: { backgroundColor: colors.surfaceAlt },
  segmentText: { color: colors.textMuted, fontWeight: '600', fontSize: 14 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingVertical: space.sm,
    minHeight: 64,
  },
  rowTitle: { color: colors.text, fontSize: 16, fontWeight: '600' },
  artistIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
